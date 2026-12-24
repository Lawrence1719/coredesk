import { randomUUID } from "node:crypto"
import { createRule, decide } from "@templates/approvals"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { moneyEntry } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, getProduct } from "@templates/inventory"
import {
  billFromOrder,
  createBill,
  deleteSupplierPayment,
  getBill,
  listBills,
  payBill,
  releaseHold,
  submitBill,
  voidBill,
} from "@templates/payables"
import {
  cancelOrder,
  createOrder,
  createSupplier,
  getOrder,
  markOrderSent,
  purchasingOptions,
  receiveGoods,
  returnToSupplier,
  submitOrder,
} from "@templates/purchasing"
import { eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { createBillAction, payBillAction } from "@/app/actions/payables"
import { receiveGoodsAction } from "@/app/actions/purchasing"
import { flushEvents } from "@/lib/events"
import { accessSettings, changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", async (original) => ({
  ...(await original<typeof import("@/lib/events")>()),
  flushEventsLater: vi.fn(),
}))

const day = "2026-12-24"
async function setup(rules = false) {
  const user = await newOrgOwner("Roasters"),
    orgId = user.orgId,
    ctx = { orgId, user }
  const reviewer = await addMember(user, "admin")
  user.client.asCurrentRequest()
  await setFeatures(ctx, {
    modules: planModules(["purchasing", "inventory", "payables"]).modules,
    purchasing: { receivingQc: true },
  })
  if (rules)
    for (const docType of ["purchase_order", "supplier_bill"] as const)
      await createRule(ctx, {
        docType,
        name: "Controller",
        steps: [{ approverType: "user", approverUserId: reviewer.id }],
      })
  const loc = await createLocation(ctx, { name: "Store room" })
  const supplier = await createSupplier(ctx, {
    name: "Acme",
    currency: "USD",
    paymentTermsDays: 30,
    leadTimeDays: 2,
  })
  const item = await createProduct(ctx, {
    sku: "TEA",
    name: "Green tea",
    unit: "kg",
    currency: "USD",
    cost: "1",
  })
  const input = {
    supplierId: supplier.id,
    locationId: loc.id,
    orderDate: day,
    currency: "USD" as const,
    lines: [{ productId: item.id, quantity: "10", unitCost: "5" }],
  }
  const po = await createOrder(ctx, input)
  await submitOrder(ctx, po.id)
  const order = async () => (await getOrder(orgId, po.id))!
  const line = (await order()).lines[0]!
  const receipt = (qty: string) => ({
    locationId: loc.id,
    receivedOn: day,
    deliveryNote: "DN-1",
    idempotencyKey: randomUUID(),
    lines: [{ lineId: line.id, accepted: qty }],
  })
  const invoice = (quantity: string, ref = "I-1") => ({
    supplierId: supplier.id,
    purchaseOrderId: po.id,
    currency: "USD" as const,
    supplierRef: ref,
    billDate: day,
    lines: [{ purchaseOrderLineId: line.id, quantity, unitCost: "5" }],
  })
  const stock = async () => (await getProduct(ctx, item.id)).onHandMilli
  const approve = async (id: string) => {
    await decide({ orgId, user: reviewer }, id, { approved: true })
    await flushEvents(orgId)
  }
  if (!rules) await markOrderSent(ctx, po.id)
  return { ctx, orgId, supplier, item, po, order, approve, line, receipt, invoice, stock, input }
}
const payment = (amount: string) => ({
  amount,
  paidOn: day,
  method: "bank_transfer" as const,
  reference: "ACH-7",
  idempotencyKey: randomUUID(),
})

it("runs two independent approvals, partial QC deliveries and a split payment without CRM or POS", async () => {
  const { ctx, po, orgId, stock, invoice, receipt, order, approve, line } = await setup(true)
  const first = receipt("6")
  expect((await receiveGoodsAction(po.id, first)).ok).toBe(false)
  const id = (await order()).approval!.id
  await expect(decide(ctx, id, { approved: true })).rejects.toThrow()
  await approve(id)
  await markOrderSent(ctx, po.id)
  const delivery = {
    ...first,
    lines: [{ lineId: line.id, accepted: "6", rejected: "1", rejectReason: "Wet" }],
  }
  expect((await receiveGoodsAction(po.id, delivery)).ok).toBe(true)
  expect(await stock()).toBe(6000)
  expect((await billFromOrder(orgId, po.id))?.lines[0]?.quantityMilli).toBe(6000)
  const b = await createBill(ctx, invoice("10"))
  expect((await submitBill(ctx, b.id)).status).toBe("on_hold")
  const pay = payment("20")
  expect((await payBillAction(b.id, pay)).ok).toBe(false)
  await receiveGoods(ctx, po.id, receipt("4"))
  expect(await stock()).toBe(10000)
  expect((await order()).status).toBe("received")
  expect((await submitBill(ctx, b.id)).status).toBe("pending_approval")
  expect((await payBillAction(b.id, pay)).ok).toBe(false)
  await approve((await getBill(orgId, b.id))!.approval!.id)
  const member = await addMember(ctx.user, "member")
  member.client.asCurrentRequest()
  expect((await payBillAction(b.id, pay)).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await payBillAction(b.id, pay)).ok).toBe(true)
  expect((await payBill(ctx, b.id, pay)).replay).toBe(true)
  expect((await getBill(orgId, b.id))?.status).toBe("partially_paid")
  await payBill(ctx, b.id, payment("30"))
  expect(await getBill(orgId, b.id)).toMatchObject({ status: "paid", paidCents: 5000 })
  const entries = await db.select().from(moneyEntry).where(eq(moneyEntry.orgId, orgId))
  expect(entries.map((e) => e.amountCents).sort((a, b) => a - b)).toEqual([-3000, -2000])
})

it("rolls back a blocked create-and-submit so the supplier reference can be corrected", async () => {
  const { ctx, po, orgId, invoice, receipt } = await setup()
  await receiveGoods(ctx, po.id, receipt("4"))
  await setFeatures(ctx, { payables: { onMismatch: "block" } })
  expect((await createBillAction(invoice("5"), true)).ok).toBe(false)
  expect(await listBills(orgId)).toHaveLength(0)
  expect((await createBill(ctx, invoice("4"))).status).toBe("draft")
})

it("does not treat a changed delivery on the same key as a successful receipt", async () => {
  const { ctx, po, stock, receipt } = await setup()
  const input = receipt("2")
  await receiveGoods(ctx, po.id, input)
  expect((await receiveGoods(ctx, po.id, input)).replay).toBe(true)
  await expect(
    receiveGoods(ctx, po.id, { ...input, lines: receipt("3").lines }),
  ).rejects.toMatchObject({ status: 409 })
  expect(await stock()).toBe(2000)
})

it("binds retries to one bill and one amount and catches stale partial payments", async () => {
  const { ctx, po, orgId, receipt, invoice } = await setup()
  await receiveGoods(ctx, po.id, receipt("10"))
  const a = await createBill(ctx, invoice("4")),
    b = await createBill(ctx, invoice("6", "I-2"))
  await submitBill(ctx, a.id)
  await submitBill(ctx, b.id)
  const input = { ...payment("5"), expectedDueCents: 2000 }
  await payBill(ctx, a.id, input)
  expect((await payBill(ctx, a.id, input)).replay).toBe(true)
  await expect(payBill(ctx, b.id, input)).rejects.toMatchObject({ status: 409 })
  await expect(payBill(ctx, a.id, { ...input, amount: "4" })).rejects.toMatchObject({ status: 409 })
  await expect(
    payBill(ctx, a.id, { ...input, idempotencyKey: randomUUID() }),
  ).rejects.toMatchObject({ status: 409 })
  expect((await getBill(orgId, a.id))?.paidCents).toBe(500)
})

it("does not cancel an order under a live bill or let an old hold bypass a new blocking rule", async () => {
  const { ctx, po, invoice, orgId } = await setup()
  const bill = await createBill(ctx, invoice("4"))
  expect((await submitBill(ctx, bill.id)).status).toBe("on_hold")
  await setFeatures(ctx, { payables: { onMismatch: "block" } })
  await expect(releaseHold(ctx, bill.id, "Override")).rejects.toMatchObject({ status: 409 })
  await expect(cancelOrder(ctx, po.id, "No shipment")).rejects.toMatchObject({ status: 409 })
  await voidBill(ctx, bill.id, "Cancelled")
  await cancelOrder(ctx, po.id, "No shipment")
  expect(await billFromOrder(orgId, po.id)).toBeNull()
})

it("rejects repeated rows in a stock return before issuing any stock", async () => {
  const { ctx, po, line, receipt, stock } = await setup()
  const input = receipt("8")
  await receiveGoods(ctx, po.id, input)
  const row = { lineId: line.id, fromStock: "2" }
  await expect(
    returnToSupplier(ctx, po.id, {
      reason: "Damage",
      locationId: input.locationId,
      lines: [row, row],
    }),
  ).rejects.toMatchObject({ status: 400 })
  expect(await stock()).toBe(8000)
})

it("detects a stale quantity even when a second delivery would fit", async () => {
  const { ctx, po, line, receipt, stock } = await setup()
  const input = {
    ...receipt("2"),
    lines: [{ lineId: line.id, accepted: "2", expectedAcceptedMilli: 0, expectedRejectedMilli: 0 }],
  }
  await receiveGoods(ctx, po.id, input)
  expect((await receiveGoods(ctx, po.id, input)).replay).toBe(true)
  await expect(
    receiveGoods(ctx, po.id, { ...input, idempotencyKey: randomUUID() }),
  ).rejects.toMatchObject({ status: 409 })
  expect(await stock()).toBe(2000)
})

it("filters receiving locations and checks assignments even on a replay", async () => {
  const { ctx, orgId, po, receipt, stock } = await setup()
  const input = receipt("2")
  const other = await createLocation(ctx, { name: "Remote" })
  const user = await addMember(ctx.user, "member")
  const member = (await accessSettings(ctx)).people.find((m) => m.email === user.email)!
  await changeAccess(ctx, {
    type: "profile",
    id: member.id,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  expect((await purchasingOptions(orgId, user)).locations.map((l) => l.id)).toEqual([other.id])
  await receiveGoods(ctx, po.id, input)
  await expect(receiveGoods({ orgId, user }, po.id, input)).rejects.toMatchObject({ status: 403 })
  await expect(receiveGoods({ orgId, user }, po.id, receipt("1"))).rejects.toMatchObject({
    status: 403,
  })
  expect(await stock()).toBe(2000)
})

it("does not move stock if Inventory is switched off after ordering", async () => {
  const { ctx, po, receipt, stock, order } = await setup()
  await setFeatures(ctx, { modules: { inventory: false } })
  await expect(receiveGoods(ctx, po.id, receipt("4"))).rejects.toMatchObject({ status: 409 })
  expect((await order()).receipts).toHaveLength(0)
  expect(await stock()).toBe(0)
})

it("reverses a payment only once when two people correct it together", async () => {
  const { ctx, po, orgId, receipt, invoice } = await setup()
  await receiveGoods(ctx, po.id, receipt("10"))
  const bill = await createBill(ctx, invoice("10"), { submit: true })
  const { payment: first } = await payBill(ctx, bill.id, payment("5"))
  await payBill(ctx, bill.id, payment("5"))
  const results = await Promise.allSettled([
    deleteSupplierPayment(ctx, first.id),
    deleteSupplierPayment(ctx, first.id),
  ])
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect((await getBill(orgId, bill.id))?.paidCents).toBe(500)
  const entries = await db.select().from(moneyEntry).where(eq(moneyEntry.orgId, orgId))
  expect(entries.map((e) => e.amountCents).sort((a, b) => a - b)).toEqual([-500, -500, 500])
})
