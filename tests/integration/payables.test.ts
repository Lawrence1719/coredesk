/**
 * Payables: supplier bills checked against orders and deliveries (none,
 * two-way, three-way), holds, approval, payments into the money ledger,
 * supplier credits, and what's owed by age.
 */
import { createRule, decide } from "@templates/approvals"
import { db } from "@templates/db"
import { moneyEntry, supplierBill, supplierBillLine, supplierCredit } from "@templates/db/schema"
import { clearSubscribers, dispatchPending, subscribe } from "@templates/events"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct } from "@templates/inventory"
import { moneyFlow } from "@templates/ledger"
import {
  addDays,
  applyCredit,
  billFromOrder,
  createBill,
  createCredit,
  deleteSupplierPayment,
  getBill,
  matchBill,
  payablesSummary,
  payBill,
  releaseHold,
  settleBill,
  submitBill,
  updateBill,
  voidBill,
} from "@templates/payables"
import {
  createOrder,
  createSupplier,
  getOrder,
  markOrderSent,
  receiveGoods,
  returnToSupplier,
  submitOrder,
} from "@templates/purchasing"
import { and, eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { newOrgOwner } from "../setup/client"

type Person = { id: string; name: string; email: string }
const ctxOf = (orgId: string, u: Person) => ({
  orgId,
  user: { id: u.id, name: u.name, email: u.email },
})
const today = () => new Date().toISOString().slice(0, 10)

afterEach(() => clearSubscribers())

/** An order for 10 kg at 9.50, with 6 kg received. */
async function setup() {
  const org = await newOrgOwner("Payer")
  const ctx = ctxOf(org.orgId, org)
  const [wh, beans, acme] = await Promise.all([
    createLocation(ctx, { name: "Warehouse" }),
    createProduct(ctx, {
      sku: "BEAN",
      name: "Coffee beans",
      unit: "kg",
      currency: "USD",
      cost: "10",
      price: "25",
    }),
    createSupplier(ctx, {
      name: "Acme Roasters",
      currency: "USD",
      paymentTermsDays: 30,
      leadTimeDays: 5,
    }),
  ])
  const po = await createOrder(ctx, {
    supplierId: acme.id,
    locationId: wh.id,
    orderDate: today(),
    currency: "USD",
    lines: [{ productId: beans.id, quantity: "10", unitCost: "9.50" }],
  })
  await submitOrder(ctx, po.id)
  await markOrderSent(ctx, po.id)
  const line = (await getOrder(org.orgId, po.id))!.lines[0]!
  await receiveGoods(ctx, po.id, {
    locationId: wh.id,
    receivedOn: today(),
    lines: [{ lineId: line.id, accepted: "6" }],
  })
  return { org, ctx, wh, beans, acme, po, line }
}
type S = Awaited<ReturnType<typeof setup>>

const bill = (s: S, ref: string, qty: string, cost = "9.50", tax = "0") =>
  createBill(s.ctx, {
    supplierId: s.acme.id,
    supplierRef: ref,
    purchaseOrderId: s.po.id,
    billDate: today(),
    currency: "USD",
    tax,
    lines: [{ purchaseOrderLineId: s.line.id, quantity: qty, unitCost: cost }],
  })

describe("matching", () => {
  it("is a pure rule for none, two-way and three-way", () => {
    const order = new Map([
      [
        "l1",
        {
          id: "l1",
          quantityMilli: 10_000,
          unitCostCents: 950,
          acceptedMilli: 6000,
          returnedStockMilli: 1000,
        },
      ],
    ])
    const line = {
      description: "Beans",
      unit: "kg",
      purchaseOrderLineId: "l1",
      quantityMilli: 6000,
      unitCostCents: 950,
    }
    const opts = { priceTolerancePercent: 0, qtyTolerancePercent: 0 }
    expect(matchBill([line], order, new Map(), { matching: "none", ...opts }, true)).toEqual([])
    expect(matchBill([line], order, new Map(), { matching: "two_way", ...opts }, true)).toEqual([])
    // Three-way: 6 accepted, 1 returned → only 5 billable.
    expect(
      matchBill([line], order, new Map(), { matching: "three_way", ...opts }, true),
    ).toHaveLength(1)
    // Price outside / inside tolerance.
    const pricey = { ...line, quantityMilli: 1000, unitCostCents: 1000 }
    expect(
      matchBill([pricey], order, new Map(), { matching: "two_way", ...opts }, true),
    ).toHaveLength(1)
    expect(
      matchBill(
        [pricey],
        order,
        new Map(),
        { matching: "two_way", priceTolerancePercent: 6, qtyTolerancePercent: 0 },
        true,
      ),
    ).toEqual([])
    // Already billed elsewhere counts.
    expect(
      matchBill(
        [{ ...line, quantityMilli: 2000 }],
        order,
        new Map([["l1", 9000]]),
        { matching: "two_way", ...opts },
        true,
      ),
    ).toHaveLength(1)
  })
})

describe("bills", () => {
  it("holds a bill for more than arrived, until someone releases it", async () => {
    const s = await setup()
    const b = await bill(s, "INV-100", "10")
    expect(b.dueDate).toBe(addDays(today(), 30))
    const held = await submitBill(s.ctx, b.id)
    expect(held.status).toBe("on_hold")
    expect(held.matchIssues[0]).toContain("only 6 kg received")
    await expect(releaseHold(s.ctx, b.id, " ")).rejects.toMatchObject({ status: 400 })
    await releaseHold(s.ctx, b.id, "Rest arrives Monday, agreed with Acme")
    expect((await getBill(s.org.orgId, b.id))?.status).toBe("approved")
  })

  it("refuses a mismatched bill when the business blocks them, and checks two-way against the order", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { payables: { onMismatch: "block" } })
    const b = await bill(s, "INV-200", "8")
    await expect(submitBill(s.ctx, b.id)).rejects.toMatchObject({ status: 409 })
    expect((await getBill(s.org.orgId, b.id))?.status).toBe("draft")
    // Two-way: 8 of 10 ordered is fine.
    await setFeatures(s.ctx, { payables: { matching: "two_way" } })
    expect((await submitBill(s.ctx, b.id)).status).toBe("approved")
    // A second bill for 3 more goes over the 10 ordered.
    const b2 = await bill(s, "INV-201", "3")
    await expect(submitBill(s.ctx, b2.id)).rejects.toMatchObject({
      message: expect.stringContaining("only 2 kg ordered"),
    })
  })

  it("refuses the same supplier invoice twice, unless the first is void", async () => {
    const s = await setup()
    const b = await bill(s, "INV-300", "6")
    await expect(bill(s, "inv-300", "1")).rejects.toMatchObject({
      fieldErrors: { supplierRef: expect.any(String) },
    })
    await voidBill(s.ctx, b.id, "Entered twice")
    await expect(bill(s, "INV-300", "6")).resolves.toBeTruthy()
  })

  it("prefills what's received and not yet billed", async () => {
    const s = await setup()
    let pre = await billFromOrder(s.org.orgId, s.po.id)
    expect(pre?.lines.map((l) => l.quantityMilli)).toEqual([6000])
    const b = await bill(s, "INV-400", "4")
    await submitBill(s.ctx, b.id)
    pre = await billFromOrder(s.org.orgId, s.po.id)
    expect(pre?.lines.map((l) => l.quantityMilli)).toEqual([2000])
  })

  it("goes through approval, and is fixed once approved", async () => {
    const s = await setup()
    subscribe("payables.settle-bill", "approval.decided", async (e) => {
      if (e.payload.docType === "supplier_bill")
        await settleBill(
          e.orgId,
          e.payload.docId,
          e.payload.approved,
          e.actorId,
          e.payload.requestId,
        )
    })
    await createRule(s.ctx, {
      docType: "supplier_bill",
      name: "Owner",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    await setFeatures(s.ctx, { approvals: { allowSelfApproval: true } })
    const b = await bill(s, "INV-500", "6", "9.50", "6.84")
    expect(b.totalCents).toBe(5700 + 684)
    expect((await submitBill(s.ctx, b.id)).status).toBe("pending_approval")
    const view = await getBill(s.org.orgId, b.id)
    await decide(s.ctx, view!.approval!.id, { approved: true })
    await dispatchPending({ orgId: s.org.orgId })
    expect((await getBill(s.org.orgId, b.id))?.status).toBe("approved")
    await expect(
      updateBill(s.ctx, b.id, {
        supplierId: s.acme.id,
        supplierRef: "INV-500",
        billDate: today(),
        currency: "USD",
        lines: [{ description: "x", quantity: "1", unitCost: "1" }],
      }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      db
        .update(supplierBill)
        .set({ totalCents: 1, subtotalCents: 1, taxCents: 0 })
        .where(eq(supplierBill.id, b.id)),
    ).rejects.toThrow()
    await expect(
      db
        .update(supplierBillLine)
        .set({ unitCostCents: 1 })
        .where(eq(supplierBillLine.billId, b.id)),
    ).rejects.toThrow()
  })
})

describe("payments and credits", () => {
  it("pays into the ledger as money out, never more than owed, and corrects removals", async () => {
    const s = await setup()
    const b = await bill(s, "INV-600", "6")
    await submitBill(s.ctx, b.id)
    // Racing payments of 30 against 57 owed: only one fits.
    const results = await Promise.allSettled(
      [0, 1, 2].map(() =>
        payBill(s.ctx, b.id, { amount: "30", paidOn: today(), method: "bank_transfer" }),
      ),
    )
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    let view = (await getBill(s.org.orgId, b.id))!
    expect(view).toMatchObject({ status: "partially_paid", paidCents: 3000 })
    // Same key twice: one payment.
    const input = {
      amount: "27",
      paidOn: today(),
      method: "cash" as const,
      idempotencyKey: "pay-key-0001",
    }
    const [a, c] = await Promise.all([payBill(s.ctx, b.id, input), payBill(s.ctx, b.id, input)])
    expect(a.payment.id).toBe(c.payment.id)
    view = (await getBill(s.org.orgId, b.id))!
    expect(view.status).toBe("paid")
    await expect(
      payBill(s.ctx, b.id, { amount: "1", paidOn: today(), method: "cash" }),
    ).rejects.toMatchObject({ status: 409 })

    const out = await db
      .select({ a: moneyEntry.amountCents })
      .from(moneyEntry)
      .where(and(eq(moneyEntry.orgId, s.org.orgId), eq(moneyEntry.source, "purchase")))
    expect(out.map((o) => o.a).sort((x, y) => x - y)).toEqual([-3000, -2700])
    const [usd] = await moneyFlow(s.org.orgId, { days: 1 })
    expect(usd?.totals.outCents).toBe(5700)

    // Removing a payment puts the money back with a correcting entry and reopens the bill.
    await deleteSupplierPayment(s.ctx, view.payments[0]!.id)
    expect((await getBill(s.org.orgId, b.id))?.status).toBe("partially_paid")
    const [after] = await moneyFlow(s.org.orgId, { days: 1 })
    expect(after?.totals.outCents).toBe(2700)
    // Bills with payments can't be voided.
    await expect(voidBill(s.ctx, b.id, "No")).rejects.toMatchObject({ status: 409 })
  })

  it("credits a return once, and the credit reduces what's owed", async () => {
    const s = await setup()
    const b = await bill(s, "INV-700", "6")
    await submitBill(s.ctx, b.id)
    const ret = await returnToSupplier(s.ctx, s.po.id, {
      reason: "Stale",
      locationId: s.wh.id,
      lines: [{ lineId: s.line.id, fromStock: "2" }],
    })
    const credit = await createCredit(s.ctx, {
      supplierId: s.acme.id,
      returnId: ret.id,
      currency: "USD",
      reason: "Stale beans",
      creditedOn: today(),
    })
    expect(credit.amountCents).toBe(1900)
    await expect(
      createCredit(s.ctx, {
        supplierId: s.acme.id,
        returnId: ret.id,
        currency: "USD",
        reason: "Again",
        creditedOn: today(),
      }),
    ).rejects.toMatchObject({ status: 400 })
    await applyCredit(s.ctx, credit.id, b.id)
    const view = (await getBill(s.org.orgId, b.id))!
    expect(view).toMatchObject({ creditedCents: 1900, status: "partially_paid" })
    await payBill(s.ctx, b.id, { amount: "38", paidOn: today(), method: "bank_transfer" })
    expect((await getBill(s.org.orgId, b.id))?.status).toBe("paid")
    // Nothing left of the credit; credits can't be edited.
    await expect(applyCredit(s.ctx, credit.id, b.id)).rejects.toBeTruthy()
    await expect(
      db.update(supplierCredit).set({ amountCents: 1 }).where(eq(supplierCredit.id, credit.id)),
    ).rejects.toThrow()
  })

  it("ages what's owed", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { payables: { matching: "none" } })
    const old = await createBill(s.ctx, {
      supplierId: s.acme.id,
      supplierRef: "OLD-1",
      billDate: addDays(today(), -70),
      dueDate: addDays(today(), -40),
      currency: "USD",
      lines: [{ description: "Repairs", quantity: "1", unitCost: "100" }],
    })
    const fresh = await createBill(s.ctx, {
      supplierId: s.acme.id,
      supplierRef: "NEW-1",
      billDate: today(),
      currency: "USD",
      lines: [{ description: "Delivery", quantity: "1", unitCost: "25" }],
    })
    await submitBill(s.ctx, old.id)
    await submitBill(s.ctx, fresh.id)
    const sum = await payablesSummary(s.org.orgId, today())
    expect(sum.aging[0]?.buckets).toMatchObject({ current: 2500, "31-60": 10000 })
    expect(sum.dueSoon.map((d) => d.supplierRef)).toEqual(["OLD-1"])
    expect(sum.bySupplier[0]).toMatchObject({ name: "Acme Roasters", cents: 12500 })
  })

  it("keeps other organizations out", async () => {
    const s = await setup()
    const b = await bill(s, "INV-800", "6")
    const other = await newOrgOwner("Other")
    const octx = ctxOf(other.orgId, other)
    expect(await getBill(other.orgId, b.id)).toBeNull()
    await expect(submitBill(octx, b.id)).rejects.toMatchObject({ status: 404 })
    await expect(
      payBill(octx, b.id, { amount: "1", paidOn: today(), method: "cash" }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      createBill(octx, {
        supplierId: s.acme.id,
        supplierRef: "X",
        billDate: today(),
        currency: "USD",
        lines: [{ description: "x", quantity: "1", unitCost: "1" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
  })
})
