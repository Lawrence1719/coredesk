import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { decide, inbox } from "@templates/approvals"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { dispatchPending } from "@templates/events"
import { setFeatures } from "@templates/features"
import {
  createLocation,
  createProduct,
  listLocations,
  listProducts,
  receiveStock,
} from "@templates/inventory"
import {
  addStation,
  changeCard,
  completeWorkOrder,
  createWorkOrder,
  getWorkOrder,
  jobCards,
  orderPlan,
  productionReport,
  publishRoute,
  qualityRegister,
  recordQuality,
  releaseWorkOrder,
  requestRelease,
  saveBom,
  saveShopPolicy,
  shopAccess,
  shopSetup,
  workOrderForLowStock,
} from "@templates/production"
import { sql } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { saveSetupAction } from "@/app/actions/business-setup"
import { completeWorkOrderAction } from "@/app/actions/production"
import { businessSetup } from "@/lib/business-setup"
import { registerSubscribers } from "@/lib/events"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("../../apps/starter/node_modules/next/cache.js", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/events", async (original) => ({
  ...(await original<typeof import("@/lib/events")>()),
  flushEventsLater: vi.fn(),
}))

const basic = { preset: "basic", cards: false, review: false, version: 1 } as const
async function onboard(preset: "basic" | "standard" | "advanced") {
  const owner = await newOrgOwner("Pilot-" + preset)
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, {
    modules: planModules(["inventory", "production", "purchasing"]).modules,
  })
  owner.client.asCurrentRequest()
  const guide = () => businessSetup(ctx)
  const save = async (step: string, values: Record<string, string> = {}) => {
    const { version } = await guide()
    const result = await saveSetupAction({ step, version, orgId: ctx.orgId, values })
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true })
  }
  await save("business", { currency: "USD", timeZone: "Asia/Manila" })
  await save("location", { name: "Factory" })
  await save("product", {
    name: "Blank",
    sku: "RAW",
    unit: "pcs",
    cost: "4",
    price: "6",
    currency: "USD",
  })
  const [site] = await listLocations(ctx)
  const [part] = (await listProducts(ctx)).rows
  await receiveStock(ctx, part!.id, { locationId: site!.id, quantity: "4", unitCost: "4" })
  const item = await createProduct(ctx, {
    name: "Bracket",
    sku: "FIN",
    unit: "pcs",
    currency: "USD",
    cost: "6",
    price: "12",
  })
  const bom = await saveBom(ctx, item.id, {
    outputQty: "1",
    components: [{ componentId: part!.id, quantity: "1" }],
    operations: [{ name: "Cut", minutes: 10, labourRate: "12" }],
  })
  expect((await shopSetup(ctx)).policy.preset).toBe("basic")
  if (preset !== "basic") {
    const station = await addStation(ctx, site!.id, "Saw")
    await publishRoute(ctx, bom.id, site!.id, [station], 0)
    await saveShopPolicy(ctx, {
      preset,
      cards: true,
      review: preset === "advanced",
      version: 0,
      standard: preset === "advanced" ? "Smooth edges" : null,
    })
  }
  const step = (await guide()).steps.find((s) => s.id === "production")!
  expect.soft(step.links.map((l) => l.href)).toContain("/production/setup")
  await save("production")
  expect((await guide()).steps.find((s) => s.id === "production")?.complete).toBe(true)
  const draft = () =>
    createWorkOrder(ctx, { locationId: site!.id, productId: item.id, quantity: "2" })
  const { id } = await draft()
  const stock = async (productId = item.id) =>
    (
      await db.execute<{ qty: number }>(
        sql`select coalesce(sum(quantity_milli),0)::int qty from stock_level where product_id=${productId} and location_id=${site!.id}`,
      )
    )[0]!.qty
  return { ctx, owner, draft, id, stock, part: part!, item }
}

it("Basic needs no factory records and disabled Production cannot post stale work", async () => {
  const { ctx, owner, id, stock, part, draft } = await onboard("basic")
  expect((await shopSetup(ctx)).stations).toHaveLength(0)
  // Consuming two of the four blanks will cross a real make-to-stock threshold.
  const sheet = await createProduct(ctx, {
    name: "Sheet",
    sku: "SHEET",
    unit: "pcs",
    currency: "USD",
    cost: "4",
    price: "6",
  })
  await saveBom(ctx, part.id, {
    outputQty: "1",
    components: [{ componentId: sheet.id, quantity: "1" }],
    operations: [],
  })
  await db.execute(
    sql`update product set replenishment='make_to_stock',reorder_point_milli=2000,reorder_qty_milli=4000 where id=${part.id}`,
  )
  await setFeatures(ctx, { production: { autoWorkOrderOnLowStock: true } })
  await releaseWorkOrder(ctx, id)
  expect(await orderPlan(ctx, id)).toBeNull()
  const input = { quantity: "2", idempotencyKey: randomUUID() }
  await setFeatures(ctx, { modules: { production: false } })
  owner.client.asCurrentRequest()
  expect((await completeWorkOrderAction(id, input)).ok).toBe(false)
  await expect(draft()).rejects.toThrow()
  await expect(completeWorkOrder(ctx, id, input)).rejects.toThrow()
  expect((await getWorkOrder(ctx.orgId, id))?.status).toBe("released")
  await db.transaction(async (t) => {
    await t.execute(sql`select set_config('test.order',${id},true)`)
    await t.execute(
      sql.raw(readFileSync(new URL("../sql/production-pause.sql", import.meta.url), "utf8")),
    )
  })
  expect(await stock(part.id)).toBe(4000)
  expect(await stock()).toBe(0)
  await setFeatures(ctx, { modules: { production: true } })
  await completeWorkOrder(ctx, id, input)
  await completeWorkOrder(ctx, id, input)
  expect(await stock()).toBe(2000)
  expect(await stock(part.id)).toBe(2000)
  expect((await productionReport(ctx, { order: id }))[0]?.cost).toMatchObject({
    accepted: 1200,
    difference: 0,
  })
  // Deliver the queued event only after the switch changes. A skipped delivery
  // must not create a surprise draft when the organization resumes.
  await setFeatures(ctx, { modules: { production: false } })
  registerSubscribers()
  const deliver = () =>
    dispatchPending({ orgId: ctx.orgId, subscriberNames: ["production.low-stock-work-order"] })
  expect(await deliver()).toEqual({ done: 1, failed: 0 })
  expect(await workOrderForLowStock(ctx.orgId, part.id)).toBeNull()
  await setFeatures(ctx, { modules: { production: true } })
  expect(await deliver()).toEqual({ done: 0, failed: 0 })
  expect(await workOrderForLowStock(ctx.orgId, part.id)).toMatchObject({
    source: "low_stock",
    quantityMilli: 4000,
  })
  expect(await workOrderForLowStock(ctx.orgId, part.id)).toBeNull()
})

it("Standard preserves assigned work across downgrade, including its remaining handoff", async () => {
  const { ctx, owner, id, draft, stock } = await onboard("standard")
  const operator = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  await releaseWorkOrder(ctx, id)
  const card = (await jobCards(ctx, id))[0]!
  await changeCard(ctx, card.id, 0, { action: "assign", userId: operator.user.id })
  await changeCard(operator, card.id, 1, { action: "start" })
  await changeCard(operator, card.id, 2, { action: "report", quantity: "1" })
  await saveShopPolicy(ctx, basic)
  expect(await orderPlan(ctx, (await draft()).id)).toBeNull()
  expect(await shopAccess(operator)).toMatchObject({ cards: false, visible: true })
  await expect(completeWorkOrder(ctx, id, { quantity: "2" })).rejects.toThrow(/card/i)
  await completeWorkOrder(ctx, id, { quantity: "1" })
  expect(await stock()).toBe(1000)
  expect((await jobCards(operator))[0]).toMatchObject({ done: 1000, revision: 3 })
})

it("Advanced retains pending review and a real inspection hold through downgrade and module suspension", async () => {
  const { owner, ctx, id, draft, stock, part } = await onboard("advanced")
  const inspector = { orgId: ctx.orgId, user: await addMember(owner, "admin") }
  const operator = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  const restricted = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  const other = await createLocation(ctx, { name: "Annex" })
  await changeAccess(ctx, {
    type: "profile",
    id: restricted.user.memberId,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  const request = await requestRelease(ctx, id, 1)
  await saveShopPolicy(ctx, basic)
  expect(await orderPlan(ctx, (await draft()).id)).toBeNull()
  await expect(releaseWorkOrder(ctx, id)).rejects.toThrow(/review/i)
  expect((await inbox(inspector)).map((r) => r.id)).toContain(request)
  await decide(inspector, request, { approved: true })
  await releaseWorkOrder(ctx, id)
  const [card] = await jobCards(ctx, id)
  await changeCard(ctx, card!.id, 0, { action: "assign", userId: operator.user.id })
  await changeCard(operator, card!.id, 1, { action: "start" })
  await changeCard(operator, card!.id, 2, { action: "report", quantity: "2" })
  await completeWorkOrder(ctx, id, { quantity: "2", idempotencyKey: randomUUID() })
  expect(await shopAccess(inspector)).toMatchObject({
    quality: false,
    showQuality: true,
    showMaterials: true,
  })
  expect(await productionReport(restricted, { order: id })).toHaveLength(0)
  expect(await qualityRegister(restricted, id)).toHaveLength(0)
  const [hold] = await qualityRegister(inspector, id)
  const pass = {
    sourceId: hold!.id,
    revision: 0,
    key: randomUUID(),
    quantity: "2",
    action: "pass",
    minutes: 0,
    note: "Checked edges",
  } as const
  await expect(recordQuality(ctx, pass)).rejects.toThrow(/independent/i)
  await setFeatures(ctx, { modules: { production: false } })
  await expect(recordQuality(inspector, pass)).rejects.toThrow()
  await setFeatures(ctx, { modules: { production: true } })
  expect(await getWorkOrder(ctx.orgId, id)).toMatchObject({ heldMilli: 2000, producedMilli: 0 })
  expect((await qualityRegister(inspector, id))[0]?.id).toBe(hold!.id)
  expect(await stock()).toBe(0)
  expect(await stock(part.id)).toBe(2000)
  expect((await productionReport(ctx, { order: id }))[0]?.cost).toMatchObject({
    total: 1200,
    accepted: 0,
    wip: 1200,
    difference: 0,
  })
})
