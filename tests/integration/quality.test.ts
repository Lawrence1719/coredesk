import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { db } from "@templates/db"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import {
  addStation,
  changeCard,
  closeWorkOrder,
  completeWorkOrder,
  createWorkOrder,
  getWorkOrder,
  jobCards,
  orderPlan,
  productionReport,
  publishRoute,
  type QualityCommand,
  type QualityRow,
  qualityRegister,
  recordQuality,
  releaseWorkOrder,
  saveBom,
  saveShopPolicy,
  shopAccess,
} from "@templates/production"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

async function fixture(cards = false) {
  const owner = await newOrgOwner("Quality workshop")
  const ctx = { orgId: owner.orgId, user: owner }
  const loc = await createLocation(ctx, { name: "Factory" })
  const make = (name: string) =>
    createProduct(ctx, { name, sku: name, unit: "pcs", currency: "USD", cost: "4", price: "12" })
  const part = await make("Blank"),
    item = await make("Bracket")
  await receiveStock(ctx, part.id, { locationId: loc.id, quantity: "11", unitCost: "4" })
  const bom = await saveBom(ctx, item.id, {
    outputQty: "1",
    components: [{ componentId: part.id, quantity: "1" }],
    operations: [{ name: "Drill", minutes: 10, labourRate: "12" }],
  })
  const input = { locationId: loc.id, productId: item.id, quantity: "10" }
  if (cards) {
    const station = await addStation(ctx, loc.id, "Drill press")
    await publishRoute(ctx, bom.id, loc.id, [station], 0)
  }
  await saveShopPolicy(ctx, {
    preset: "basic",
    cards,
    review: false,
    materials: false,
    version: 0,
    standard: "Bore 10 ± 0.1 mm. No burrs.",
  })
  const { id } = await createWorkOrder(ctx, input)
  await releaseWorkOrder(ctx, id)
  const stock = async (productId = item.id) =>
    (
      await db.execute(
        sql`select coalesce(sum(quantity_milli),0)::int qty from stock_level where product_id=${productId}`,
      )
    )[0]?.qty
  const find = async (kind: QualityRow["kind"]) => {
    const row = (await qualityRegister(ctx, id)).find((r) => r.kind === kind && r.available > 0)
    if (!row) throw Error("Missing " + kind)
    return row
  }
  return { ctx, owner, id, input, part, stock, find }
}
const command = (
  r: QualityRow,
  action: QualityCommand["action"],
  quantity = "1",
): QualityCommand => ({
  sourceId: r.id,
  revision: r.revision,
  key: randomUUID(),
  action,
  quantity,
  note: "10.0 mm · checked finish",
  minutes: action === "repair" ? 10 : 0,
})
it("holds ten, receives eight once, repairs and reinspects one, scraps one and makes a replacement", async () => {
  const { ctx, owner, id, part, stock, find } = await fixture()
  const inspector = { orgId: ctx.orgId, user: await addMember(owner, "admin") }
  const receipts = () =>
    db.execute(
      sql`select payload from business_event where ref_id=${id} and type='work_order.completed'`,
    )
  const report = { quantity: "10", idempotencyKey: randomUUID() }
  await completeWorkOrder(ctx, id, report)
  await completeWorkOrder(ctx, id, report)
  expect(await stock()).toBe(0)
  expect(await stock(part.id)).toBe(1000)
  await expect(completeWorkOrder(ctx, id, { quantity: "1" })).rejects.toThrow()
  await expect(closeWorkOrder(ctx, id)).rejects.toThrow(/held|quality/i)
  expect((await productionReport(ctx, { order: id }))[0]).toMatchObject({
    cost: { total: 6000, accepted: 0, wip: 6000, loss: 0 },
    yieldPercent: null,
  })
  const hold = await find("hold")
  await db.transaction(async (t) => {
    await t.execute(
      sql`select set_config('test.hold',${hold.id},true),set_config('test.inspector',${inspector.user.id},true)`,
    )
    await t.execute(sql.raw(readFileSync(new URL("../sql/quality.sql", import.meta.url), "utf8")))
  })
  await expect(recordQuality(ctx, command(hold, "pass"))).rejects.toThrow(/independent/i)
  await expect(recordQuality(ctx, command(hold, "receive"))).rejects.toThrow()
  await recordQuality(inspector, command(hold, "pass", "8"))
  await expect(recordQuality(inspector, command(hold, "pass"))).rejects.toThrow(/changed/i)
  await recordQuality(inspector, command(await find("hold"), "rework"))
  await recordQuality(inspector, command(await find("hold"), "reject"))
  expect(await stock()).toBe(0)
  expect(await receipts()).toHaveLength(0)
  const receipt = command(await find("pass"), "receive", "8")
  await Promise.all([recordQuality(ctx, receipt), recordQuality(ctx, receipt)])
  expect(await stock()).toBe(8000)
  expect(await receipts()).toHaveLength(1)
  await expect(recordQuality(ctx, { ...receipt, quantity: "1" })).rejects.toThrow()
  await recordQuality(ctx, command(await find("rework"), "repair"))
  const repaired = await find("repair")
  expect(repaired.balanceCents).toBe(800)
  await expect(recordQuality(ctx, command(repaired, "pass"))).rejects.toThrow(/independent/i)
  await recordQuality(inspector, command(repaired, "pass"))
  await recordQuality(ctx, command(await find("pass"), "receive"))
  expect(await stock()).toBe(9000)
  await recordQuality(ctx, command(await find("reject"), "dispose"))
  await expect(closeWorkOrder(ctx, id)).rejects.toThrow(/reason/i)
  await completeWorkOrder(ctx, id, { quantity: "1", labourMinutes: 0 })
  await recordQuality(inspector, command(await find("hold"), "pass"))
  await recordQuality(ctx, command(await find("pass"), "receive"))
  await closeWorkOrder(ctx, id)
  expect(await stock()).toBe(10000)
  expect(await stock(part.id)).toBe(0)
  expect(await getWorkOrder(ctx.orgId, id)).toMatchObject({
    heldMilli: 0,
    scrapMilli: 1000,
    producedMilli: 10000,
    status: "completed",
    absorbedMaterialCents: 4400,
    labourCostCents: 2200,
  })
  const history = await qualityRegister(ctx, id)
  expect(history.filter((r) => r.kind === "receive").reduce((n, r) => n + r.costCents, 0)).toBe(
    6000,
  )
  expect(history.find((r) => r.kind === "dispose")?.costCents).toBe(600)
  const summary = (await productionReport(ctx, { order: id }))[0]!
  expect(summary.cost).toMatchObject({
    total: 6600,
    materials: 4400,
    labour: 2200,
    rework: 200,
    accepted: 6000,
    loss: 600,
    wip: 0,
    difference: 0,
    estimate: 6000,
    variance: 600,
    volume: 0,
  })
  expect(summary.yieldPercent).toBeCloseTo(900 / 11)
  expect(summary.rework).toBe(1000)
  expect(summary.efficiency).toBeNull()
})
it("keeps inspections independent and site-scoped, including after a downgrade", async () => {
  const { ctx, owner, id, input, stock, find } = await fixture()
  await expect(completeWorkOrder(ctx, id, { quantity: "2" })).rejects.toThrow(/inspector/i)
  const inspector = { orgId: ctx.orgId, user: await addMember(owner, "admin") }
  const worker = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  await completeWorkOrder(ctx, id, { quantity: "2" })
  expect((await productionReport(ctx, { order: id }))[0]).toMatchObject({
    cost: { total: 1200, accepted: 0, wip: 1200, loss: 0 },
    yieldPercent: null,
  })
  const hold = await find("hold")
  await expect(recordQuality(worker, command(hold, "pass"))).rejects.toThrow()
  await expect(recordQuality(inspector, command(hold, "pass", "3"))).rejects.toThrow()
  await expect(recordQuality(inspector, { ...command(hold, "pass"), note: " " })).rejects.toThrow()
  await saveShopPolicy(ctx, {
    version: 1,
    preset: "basic",
    review: false,
    cards: false,
    materials: false,
  })
  expect(await orderPlan(ctx, (await createWorkOrder(ctx, input)).id)).toBeNull()
  expect(await shopAccess(ctx)).toMatchObject({ quality: false, showQuality: true })
  await recordQuality(inspector, command(hold, "pass", "2"))
  const receipt = command(await find("pass"), "receive", "2")
  await setFeatures(ctx, { modules: { inventory: false } })
  await expect(recordQuality(ctx, receipt)).rejects.toThrow()
  await setFeatures(ctx, { modules: { inventory: true } })
  await recordQuality(ctx, receipt)
  await closeWorkOrder(ctx, id, "Customer reduced order")
  expect(await getWorkOrder(ctx.orgId, id)).toMatchObject({ shortReason: "Customer reduced order" })
  expect(await stock()).toBe(2000)
  const other = await createLocation(ctx, { name: "Outlet" })
  await changeAccess(ctx, {
    type: "profile",
    id: worker.user.memberId,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  expect(await qualityRegister(worker, id)).toHaveLength(0)
  await expect(recordQuality(worker, receipt)).rejects.toThrow()
})
it("links the queue only to eligible roles and keeps pending work visible", async () => {
  const { ctx, owner, id, find } = await fixture()
  const worker = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  await completeWorkOrder(worker, id, { quantity: "10" })
  const map = (await loadWorkflow("production", "mine")).flow
  expect(map?.steps.find((s) => s.id === "inspect")?.href).toBeNull()
  expect(map?.steps.some((s) => s.id === "dispose" || s.id === "repair")).toBe(false)
  expect(map?.branches.find((b) => b.via?.id === "repair")?.via).toMatchObject({
    href: "/production/quality",
    highlight: true,
  })
  expect(map?.branches.find((b) => b.via?.id === "dispose")?.via?.href).toBeNull()
  owner.client.asCurrentRequest()
  expect((await loadWorkflow("production")).flow?.steps.find((s) => s.id === "inspect")?.href).toBe(
    "/production/quality",
  )
  await recordQuality(ctx, {
    ...command(await find("hold"), "rework"),
    note: "Remove burr at bore",
  })
  expect((await find("hold")).available).toBe(9000)
})

it("counts held units once against the last card and preserves costs over partial receipts", async () => {
  const { ctx, owner, id, stock, find } = await fixture(true)
  const operator = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  const [card] = await jobCards(ctx)
  if (!card) throw Error("Missing drill card")
  await changeCard(ctx, card.id, 0, { action: "assign", userId: operator.user.id })
  await changeCard(operator, card.id, 1, { action: "start" })
  await changeCard(operator, card.id, 2, { action: "report", quantity: "3" })
  await completeWorkOrder(operator, id, { quantity: "3", labourMinutes: 1 })
  expect((await orderPlan(ctx, id))?.ready).toBe(0)
  await expect(completeWorkOrder(operator, id, { quantity: "1" })).rejects.toThrow(/handed off/)
  await recordQuality(ctx, command(await find("hold"), "pass", "3"))
  const passed = await find("pass")
  const result = await Promise.allSettled([
    recordQuality(ctx, command(passed, "receive")),
    recordQuality(ctx, command(passed, "receive")),
  ])
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect(await stock()).toBe(1000)
  await recordQuality(ctx, command(await find("pass"), "receive", "2"))
  expect(await stock()).toBe(3000)
  expect(
    (await qualityRegister(ctx, id)).filter((r) => r.kind === "receive").map((r) => r.costCents),
  ).toEqual([407, 813])
  await closeWorkOrder(ctx, id, "Only three needed")
})
