import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import {
  moneyEntry,
  product,
  purchaseOrder,
  purchaseRequisition,
  purchaseRequisitionLine,
} from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, getProduct, receiveStock } from "@templates/inventory"
import { checkout, getSale, openShift, refundSale, saveRegister } from "@templates/pos"
import { parseRange } from "@templates/reports"
import { eq } from "drizzle-orm"
import { expect, it } from "vitest"
import { GET } from "@/app/(app)/dashboard/pos-performance/export/route"
import { loadDashboard } from "@/lib/dashboard"
import { flushEvents } from "@/lib/events"
import { posPerformance } from "@/lib/pos-performance"
import { addMember, newOrgOwner } from "../setup/client"

it("links one checkout to stock, cash, a draft reorder and the dashboard, even on retry", async () => {
  const user = await newOrgOwner("Corner shop")
  const ctx = { orgId: user.orgId, user }
  await setFeatures(ctx, {
    modules: planModules(["pos", "inventory", "purchasing"]).modules,
    automation: { posJournal: true },
    business: { currency: "USD" },
    purchasing: { autoRequestOnLowStock: true },
  })
  user.client.asCurrentRequest()
  const location = await createLocation(ctx, { name: "Front" })
  const item = await createProduct(ctx, {
    name: "Tea",
    sku: "TEA",
    unit: "bag",
    currency: "USD",
    price: "5",
    cost: "3",
    reorderPoint: "3",
    reorderQty: "10",
    replenishment: "buy",
  })
  await receiveStock(ctx, item.id, { locationId: location.id, quantity: "5" })
  const till = await saveRegister(ctx, null, { name: "Front", locationId: location.id })
  await openShift(ctx, till.id, { openingFloat: "0" })
  const input = {
    registerId: till.id,
    clientKey: randomUUID(),
    lines: [{ productId: item.id, quantity: "2" }],
    payments: [{ tender: "cash" as const, amount: "20" }],
  }
  const { sale } = await checkout(ctx, input)
  await flushEvents(ctx.orgId)
  expect(await checkout(ctx, input)).toMatchObject({ replay: true, sale: { id: sale.id } })
  await flushEvents(ctx.orgId)

  const stock = async () => (await getProduct(ctx, item.id)).onHandMilli
  const cash = async () => (await loadDashboard(parseRange("7d"))).money?.[0]?.totals.netCents
  const entries = () => db.select().from(moneyEntry).where(eq(moneyEntry.orgId, ctx.orgId))
  expect(await stock()).toBe(3000)
  expect(await entries()).toMatchObject([
    { refId: sale.id, refType: "pos_sale", amountCents: 1000 },
  ])
  expect(await cash()).toBe(1000)
  const drafts = await db
    .select()
    .from(purchaseRequisition)
    .where(eq(purchaseRequisition.orgId, ctx.orgId))
  expect(drafts).toMatchObject([{ source: "low_stock", status: "draft" }])
  expect(
    await db
      .select()
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, drafts[0]!.id)),
  ).toMatchObject([{ productId: item.id, quantityMilli: 10000 }])
  expect(
    await db.select().from(purchaseOrder).where(eq(purchaseOrder.orgId, ctx.orgId)),
  ).toHaveLength(0)

  const report = () => posPerformance(parseRange("7d"))
  const download = () =>
    GET(new Request("http://localhost/dashboard/pos-performance/export?range=7d"))
  expect((await report())?.totals).toMatchObject([
    { currency: "USD", netSales: 1000, knownCost: 600, grossProfit: 400, missing: 0, skipped: 0 },
  ])
  await db.update(product).set({ costCents: 800 }).where(eq(product.id, item.id))
  const [line] = (await getSale(ctx, sale.id)).lines
  const refund = await refundSale(ctx, sale.id, {
    registerId: till.id,
    tender: "cash",
    reason: "One unopened bag",
    restock: true,
    lines: [{ lineId: line!.id, quantity: "1" }],
  })
  expect(await stock()).toBe(4000)
  expect(await entries()).toHaveLength(2)
  expect(await entries()).toContainEqual(
    expect.objectContaining({ refId: refund.id, refType: "pos_refund", amountCents: -500 }),
  )
  expect(await cash()).toBe(500)
  expect((await report())?.totals).toMatchObject([
    { netSales: 500, knownCost: 300, grossProfit: 200, missing: 0, skipped: 0 },
  ])
  expect(await (await download()).text()).toContain('"USD","5","0","5","3","2"')
  const cashier = await addMember(user, "member")
  cashier.client.asCurrentRequest()
  expect(await report()).toBeNull()
  expect((await download()).status).toBe(403)
  expect(JSON.stringify(await getSale({ orgId: ctx.orgId, user: cashier }, sale.id))).not.toMatch(
    /costCents|grossProfit/i,
  )
})
