import "@/lib/retail"
import { randomUUID } from "node:crypto"
import {
  createRule,
  decide,
  inbox,
  ReviewPending,
  retailRequest,
  withdrawRetail,
} from "@templates/approvals"
import { createCatalogItem, listCatalogItems } from "@templates/catalog"
import { BUSINESS_PRESETS, planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { setFeatures } from "@templates/features"
import {
  countStock,
  createLocation,
  createProduct,
  getProduct,
  issueStock,
  receiveStock,
} from "@templates/inventory"
import { checkout, closeShift, getSale, openShift, refundSale, saveRegister } from "@templates/pos"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { startTracking } from "@/lib/track-catalog"
import { addMember, newOrgOwner } from "../setup/client"

const good = {
  sku: "OAT",
  kind: "good" as const,
  name: "Oats",
  unit: "kg",
  price: "5",
  currency: "USD" as const,
}
async function shop() {
  const org = await newOrgOwner("Shop")
  const ctx = { orgId: org.orgId, user: org }
  const reviewer = { orgId: org.orgId, user: await addMember(org, "admin") }
  const loc = await createLocation(ctx, { name: "Shop floor" })
  return { ctx, reviewer, locationId: loc.id }
}
async function pending(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof ReviewPending) return e.requestId
    throw e
  }
  throw new Error("Expected a pending review")
}
const steps = [{ approverType: "role" as const, approverRole: "admin" as const }]

it("separates preset switches from package dependencies", () => {
  for (const p of BUSINESS_PRESETS) {
    const { modules } = planModules(p.modules)
    expect(
      Object.keys(modules)
        .filter((k) => modules[k as keyof typeof modules])
        .sort(),
    ).toEqual([...p.modules].sort())
  }
  expect(BUSINESS_PRESETS.find((p) => p.id === "shop")?.modules).toEqual(["inventory", "pos"])
})

it("reviews counted differences without posting and rejects stale and repeated execution", async () => {
  const { ctx, reviewer, locationId } = await shop()
  const { id } = await createProduct(ctx, { ...good, cost: "2" })
  await createRule(ctx, {
    docType: "stock_variance",
    name: "Review $4+",
    minAmount: "4",
    currency: "USD",
    steps,
  })
  const stock = async () => (await getProduct(ctx, id)).levels[0]?.quantityMilli
  await countStock(ctx, id, { locationId, counted: "1" })
  const data = { locationId, counted: "3" }
  const request = await pending(countStock(ctx, id, data))
  expect(await stock()).toBe(1000)
  const clerk = await addMember(ctx.user, "member")
  await expect(
    db.execute(
      sql`insert into approval_decision(org_id,request_id,step,decider_id,approved) values (${ctx.orgId},${request},0,${clerk.id},true)`,
    ),
  ).rejects.toMatchObject({ cause: { code: "23514" } })
  await expect(
    db.execute(sql`update approval_request set executed_at=now() where id=${request}`),
  ).rejects.toMatchObject({ cause: { code: "23514" } })
  expect((await inbox(reviewer)).map((r) => r.id)).toContain(request)
  await expect(decide(ctx, request, { approved: true })).rejects.toMatchObject({ status: 403 })
  await expect(setFeatures(ctx, { modules: { inventory: false } })).rejects.toMatchObject({
    status: 409,
  })
  await expect(
    db.execute(
      sql`insert into stock_movement(org_id,product_id,location_id,kind,quantity_milli,balance_after_milli,created_by) values (${ctx.orgId},${id},${locationId},'count',2000,3000,${ctx.user.id})`,
    ),
  ).rejects.toMatchObject({ cause: { code: "23514" } })
  await decide(reviewer, request, { approved: true })
  await expect(countStock(reviewer, id, data, request)).rejects.toMatchObject({ status: 409 })
  await receiveStock(ctx, id, { locationId, quantity: "1" })
  await expect(countStock(ctx, id, data, request)).rejects.toThrow("changed")
  await issueStock(ctx, id, { locationId, quantity: "1", reason: "sold" })
  await expect(countStock(ctx, id, data, request)).rejects.toThrow("changed")
  await withdrawRetail(ctx, request)
  const next = { ...data, counted: "5" }
  const review = await pending(countStock(ctx, id, next))
  await decide(reviewer, review, { approved: true })
  const results = await Promise.allSettled([
    countStock(ctx, id, next, review),
    countStock(ctx, id, next, review),
  ])
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect(await stock()).toBe(5000)
  expect((await retailRequest(ctx, review)).executedAt).not.toBeNull()
  await expect(withdrawRetail(ctx, review)).rejects.toThrow("closed")
})

it("keeps old receipts stockless and posts reviewed returns once against original lines", async () => {
  const { ctx, reviewer, locationId } = await shop()
  const item = await createCatalogItem(ctx, good)
  const till = await saveRegister(ctx, null, { name: "Front", locationId })
  const shift = await openShift(ctx, till.id, { openingFloat: "0" })
  const sell = (tracked: boolean) =>
    checkout(ctx, {
      registerId: till.id,
      clientKey: randomUUID(),
      payments: [{ tender: "cash", amount: "10" }],
      lines: [
        { ...(tracked ? { productId: item.id } : { catalogItemId: item.id }), quantity: "2" },
      ],
    })
  const before = (await sell(false)).sale
  const input = { itemId: item.id, locationId, counted: "8.5", cost: "1" }
  await expect(startTracking(ctx, input)).rejects.toThrow("Close all shifts")
  await closeShift(ctx, shift.id, { countedCash: "10" })
  await startTracking(ctx, input)
  await expect(startTracking(ctx, input)).rejects.toThrow("untracked")
  await expect(
    db.execute(
      sql`update catalog_item set status='active',tracking_started_at=null where id=${item.id}`,
    ),
  ).rejects.toMatchObject({ cause: { code: "23514" } })
  expect(await listCatalogItems(ctx, "USD")).toHaveLength(0)
  const stock = async () => (await getProduct(ctx, item.id)).levels[0]?.quantityMilli
  expect(await stock()).toBe(8500)
  const returnShift = await openShift(ctx, till.id, { openingFloat: "50" })
  await expect(sell(false)).rejects.toThrow()
  const old = (await getSale(ctx, before.id)).lines[0]!
  expect(old).toMatchObject({ productId: null, catalogItemId: item.id })
  const refund = {
    registerId: till.id,
    tender: "cash" as const,
    reason: "Returned",
    restock: true,
    lines: [{ lineId: old.id, quantity: "1" }],
  }
  expect((await refundSale(ctx, before.id, refund)).restocked).toBe(false)
  expect(await stock()).toBe(8500)
  await setFeatures(ctx, { automation: { posJournal: true } })
  const after = (await sell(true)).sale
  const journal = () => db.execute(sql`select id from pos_journal where sale_id=${after.id}`)
  expect(await stock()).toBe(6500)
  const line = (await getSale(ctx, after.id)).lines[0]!
  await createRule(ctx, { docType: "pos_refund", name: "All returns", steps })
  const data = { ...refund, lines: [{ lineId: line.id, quantity: "1" }] }
  const rejected = await pending(refundSale(ctx, after.id, data))
  await decide(reviewer, rejected, { approved: false, note: "Check receipt" })
  await expect(refundSale(ctx, after.id, data, rejected)).rejects.toThrow("completion")
  const request = await pending(refundSale(ctx, after.id, data))
  await decide(reviewer, request, { approved: true })
  expect(await stock()).toBe(6500)
  expect((await getSale(ctx, after.id)).lines[0]?.refundedCents).toBe(0)
  await expect(refundSale(ctx, after.id, { ...data, restock: false }, request)).rejects.toThrow(
    "changed",
  )
  // A raw header with the exact approved values but no lines fails at commit.
  await expect(
    db.execute(sql`insert into pos_refund
    (id,org_id,sale_id,shift_id,tender,amount_cents,reason,restocked,created_by)
    values (${request},${ctx.orgId},${after.id},${returnShift.id},'cash',500,'Returned',true,${ctx.user.id})`),
  ).rejects.toMatchObject({
    cause: { code: "23514", message: "Incomplete or repeated reviewed refund lines" },
  })
  expect((await retailRequest(ctx, request)).executedAt).toBeNull()
  expect(await journal()).toHaveLength(1)
  await refundSale(ctx, after.id, data, request)
  expect(await journal()).toHaveLength(2)
  await expect(refundSale(ctx, after.id, data, request)).rejects.toThrow()
  expect(await stock()).toBe(7500)
  expect((await getSale(ctx, after.id)).lines[0]?.refundedCents).toBe(500)
})

it("requires a real opening count, active good, same-tenant location and both modules", async () => {
  const { ctx, locationId } = await shop()
  const other = await shop()
  const item = await createCatalogItem(ctx, good)
  const service = await createCatalogItem(ctx, { ...good, kind: "service", sku: "HOUR" })
  const data = { itemId: item.id, locationId, counted: "0", cost: "0" }
  for (const patch of [{ counted: "" }, { itemId: service.id }, { locationId: other.locationId }])
    await expect(startTracking(ctx, { ...data, ...patch })).rejects.toThrow()
  await setFeatures(ctx, { modules: { inventory: false } })
  await expect(startTracking(ctx, data)).rejects.toThrow("Enable")
  await setFeatures(ctx, { modules: { inventory: true } })
  await startTracking(ctx, data)
  expect((await getProduct(ctx, item.id)).levels[0]?.quantityMilli).toBe(0)
})
