/**
 * Purchasing: suppliers and price lists, purchase requests through approval,
 * supplier quotes, purchase orders, receiving (quality checks, partial
 * deliveries, tolerance) and returns, in every mode a business can choose.
 */
import { createRule, decide } from "@templates/approvals"
import { createCustomer, listCustomers } from "@templates/crm"
import { db } from "@templates/db"
import {
  goodsReceipt,
  goodsReceiptLine,
  product,
  purchaseOrder,
  purchaseOrderLine,
  purchaseRequisition,
  purchaseRequisitionLine,
  stockLevel,
} from "@templates/db/schema"
import { clearSubscribers, dispatchPending, subscribe } from "@templates/events"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, issueStock, receiveStock } from "@templates/inventory"
import {
  addQuote,
  cancelOrder,
  chooseQuote,
  closeOrder,
  createOrder,
  createRequest,
  createSupplier,
  getOrder,
  getRequest,
  listSuppliers,
  markOrderSent,
  ordersFromRequest,
  receiveGoods,
  requestLowStock,
  returnToSupplier,
  setSupplierPrice,
  setSupplierRole,
  settleOrder,
  settleRequest,
  submitOrder,
  submitRequest,
  supplyForProducts,
} from "@templates/purchasing"
import { and, eq, sql } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { addMember, newOrgOwner } from "../setup/client"

type Person = { id: string; name: string; email: string }
const ctxOf = (orgId: string, u: Person) => ({
  orgId,
  user: { id: u.id, name: u.name, email: u.email },
})
const today = () => new Date().toISOString().slice(0, 10)

afterEach(() => clearSubscribers())

async function setup() {
  const org = await newOrgOwner("Buyer")
  const staff = await addMember(org, "member")
  const ctx = ctxOf(org.orgId, org)
  const staffCtx = ctxOf(org.orgId, staff)
  const [wh, beans, cups, acme, bolt] = await Promise.all([
    createLocation(ctx, { name: "Warehouse" }),
    createProduct(ctx, {
      sku: "BEAN",
      name: "Coffee beans",
      unit: "kg",
      currency: "USD",
      cost: "10",
      price: "25",
      reorderPoint: "5",
      reorderQty: "20",
    }),
    createProduct(ctx, {
      sku: "CUP",
      name: "Paper cups",
      unit: "pcs",
      currency: "USD",
      cost: "0.1",
      price: "0",
    }),
    createSupplier(ctx, {
      name: "Acme Roasters",
      currency: "USD",
      paymentTermsDays: 30,
      leadTimeDays: 5,
    }),
    createSupplier(ctx, {
      name: "Bolt Packaging",
      currency: "USD",
      paymentTermsDays: 15,
      leadTimeDays: 3,
    }),
  ])
  await setSupplierPrice(ctx, acme.id, {
    productId: beans.id,
    unitCost: "9.50",
    currency: "USD",
    minQty: "10",
  })
  await setSupplierPrice(ctx, bolt.id, { productId: cups.id, unitCost: "0.08", currency: "USD" })
  await db.update(product).set({ preferredSupplierId: acme.id }).where(eq(product.id, beans.id))
  await db.update(product).set({ preferredSupplierId: bolt.id }).where(eq(product.id, cups.id))
  return { org, staff, ctx, staffCtx, wh, beans, cups, acme, bolt }
}
type S = Awaited<ReturnType<typeof setup>>

async function onHand(productId: string) {
  const [r] = await db
    .select({
      q: sql<number>`coalesce(sum(${stockLevel.quantityMilli}), 0)::bigint`.mapWith(Number),
    })
    .from(stockLevel)
    .where(eq(stockLevel.productId, productId))
  return r?.q ?? 0
}

/** A sent order for beans (and optionally cups), ready to receive. */
async function sentOrder(s: S, beansQty = "10", withCups = false) {
  const po = await createOrder(s.ctx, {
    supplierId: s.acme.id,
    locationId: s.wh.id,
    orderDate: today(),
    currency: "USD",
    lines: [
      { productId: s.beans.id, quantity: beansQty },
      ...(withCups ? [{ productId: s.cups.id, quantity: "100", unitCost: "0.08" }] : []),
    ],
  })
  await submitOrder(s.ctx, po.id)
  await markOrderSent(s.ctx, po.id)
  return (await getOrder(s.org.orgId, po.id))!
}

describe("suppliers", () => {
  it("keeps one contacts list: suppliers, customers, or both", async () => {
    const s = await setup()
    // Supplier-only contacts stay out of the customer list.
    const customers = await listCustomers({ orgId: s.org.orgId })
    expect(customers.rows.map((c) => c.name)).not.toContain("Acme Roasters")
    // A customer you also buy from becomes a supplier without a second record.
    const cafe = await createCustomer(s.ctx, { kind: "company", name: "Bluebay", status: "active" })
    await setSupplierRole(s.ctx, cafe.id, true)
    expect((await listSuppliers(s.org.orgId)).map((x) => x.name)).toEqual([
      "Acme Roasters",
      "Bluebay",
      "Bolt Packaging",
    ])
    // A supplier with open orders can't be unmarked; a supplier-only contact can't lose its only role.
    await expect(setSupplierRole(s.ctx, s.acme.id, false)).rejects.toMatchObject({ status: 409 })
    // Prices only for this org's products and suppliers.
    const other = await newOrgOwner("Other")
    await expect(
      setSupplierPrice(ctxOf(other.orgId, other), s.acme.id, {
        productId: s.beans.id,
        unitCost: "1",
        currency: "USD",
      }),
    ).rejects.toMatchObject({ status: 400 })
  })
})

describe("purchase requests", () => {
  it("goes through approval, then becomes one order per supplier at list prices", async () => {
    const s = await setup()
    subscribe("purchasing.settle-request", "approval.decided", async (e) => {
      if (e.payload.docType === "purchase_requisition")
        await settleRequest(
          e.orgId,
          e.payload.docId,
          e.payload.approved,
          e.actorId,
          e.payload.requestId,
        )
    })
    await createRule(s.ctx, {
      docType: "purchase_requisition",
      name: "Owner signs",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    const r = await createRequest(s.staffCtx, {
      title: "Weekly restock",
      currency: "USD",
      lines: [
        { productId: s.beans.id, quantity: "20" },
        { productId: s.cups.id, quantity: "500" },
      ],
    })
    // Estimates come from each product's preferred supplier's list price.
    expect(r.estimatedTotalCents).toBe(20 * 950 + 500 * 8)
    await expect(ordersFromRequest(s.ctx, r.id)).rejects.toMatchObject({ status: 409 })
    const a = await submitRequest(s.staffCtx, r.id, { canManage: false })
    if (a.status !== "pending") throw new Error("expected pending")
    const coverage = async () =>
      (await supplyForProducts(db, s.org.orgId, [s.beans.id, s.cups.id])).map(
        ({ product, requestedMilli, onOrderMilli }) => ({
          id: product.id,
          requestedMilli,
          onOrderMilli,
        }),
      )
    expect(await coverage()).toContainEqual({
      id: s.beans.id,
      requestedMilli: 20000,
      onOrderMilli: 0,
    })
    await decide(s.ctx, a.requestId, { approved: true })
    await dispatchPending({ orgId: s.org.orgId })
    expect((await getRequest(s.org.orgId, r.id))?.status).toBe("approved")

    const orders = await ordersFromRequest(s.ctx, r.id, { locationId: s.wh.id })
    expect(orders.map((o) => o.supplierId).sort()).toEqual([s.acme.id, s.bolt.id].sort())
    expect(orders.find((o) => o.supplierId === s.acme.id)?.totalCents).toBe(19000)
    expect(orders.find((o) => o.supplierId === s.bolt.id)?.paymentTermsDays).toBe(15)
    expect((await getRequest(s.org.orgId, r.id))?.status).toBe("ordered")
    expect(await coverage()).toContainEqual({
      id: s.beans.id,
      requestedMilli: 0,
      onOrderMilli: 20000,
    })
    // Can't order twice.
    await expect(ordersFromRequest(s.ctx, r.id)).rejects.toMatchObject({ status: 409 })

    // Cancelling an order frees its lines: the request can be ordered again.
    await cancelOrder(s.ctx, orders[0]!.id, "Wrong week")
    const again = await getRequest(s.org.orgId, r.id)
    expect(again?.status).toBe("approved")
    // A partially converted request must not double-count its still-ordered line.
    const remaining = await coverage()
    expect(remaining.filter((l) => l.requestedMilli > 0)).toHaveLength(1)
    expect(remaining.filter((l) => l.onOrderMilli > 0)).toHaveLength(1)
    expect(remaining.every((l) => l.onOrderMilli === 0 || l.requestedMilli === 0)).toBe(true)
    expect((await ordersFromRequest(s.ctx, r.id, { locationId: s.wh.id })).length).toBe(1)
  })

  it("refuses to order items with no supplier", async () => {
    const s = await setup()
    const r = await createRequest(s.ctx, {
      title: "Odds and ends",
      currency: "USD",
      lines: [{ description: "Spare grinder burr", quantity: "1", estUnitCost: "40" }],
    })
    await submitRequest(s.ctx, r.id, { canManage: true })
    await expect(ordersFromRequest(s.ctx, r.id)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("Spare grinder burr"),
    })
  })

  it("needs enough supplier quotes above the amount, and orders at the chosen price", async () => {
    const s = await setup()
    await setFeatures(s.ctx, {
      purchasing: { quotes: "above", quotesAboveCents: 10_000, quotesMin: 2 },
    })
    const r = await createRequest(s.ctx, {
      title: "Big beans order",
      currency: "USD",
      lines: [{ productId: s.beans.id, quantity: "50" }],
    })
    await submitRequest(s.ctx, r.id, { canManage: true })
    await expect(ordersFromRequest(s.ctx, r.id)).rejects.toMatchObject({
      message: expect.stringContaining("quotes"),
    })
    const lineId = (await getRequest(s.org.orgId, r.id))!.lines[0]!.id
    await setSupplierRole(
      s.ctx,
      (await createCustomer(s.ctx, { kind: "company", name: "Cheaper Co", status: "active" })).id,
      true,
    )
    const cheap = (await listSuppliers(s.org.orgId)).find((x) => x.name === "Cheaper Co")!
    const q1 = await addQuote(s.ctx, r.id, {
      supplierId: s.acme.id,
      prices: [{ requestLineId: lineId, unitCost: "9.20" }],
    })
    await expect(chooseQuote(s.ctx, q1.id)).rejects.toMatchObject({
      message: expect.stringContaining("at least 2"),
    })
    const q2 = await addQuote(s.ctx, r.id, {
      supplierId: cheap.id,
      prices: [{ requestLineId: lineId, unitCost: "8.75" }],
    })
    await chooseQuote(s.ctx, q2.id)
    const [po] = await ordersFromRequest(s.ctx, r.id, { locationId: s.wh.id })
    expect(po).toMatchObject({ supplierId: cheap.id, quoteId: q2.id, totalCents: 50 * 875 })
    const view = await getRequest(s.org.orgId, r.id)
    expect(view?.quotes.map((q) => q.status).sort()).toEqual(["chosen", "declined"])

    // Small requests skip quotes under "above".
    const small = await createRequest(s.ctx, {
      title: "A few",
      currency: "USD",
      lines: [{ productId: s.beans.id, quantity: "2" }],
    })
    await submitRequest(s.ctx, small.id, { canManage: true })
    expect(await ordersFromRequest(s.ctx, small.id, { locationId: s.wh.id })).toHaveLength(1)
  })

  it("collects products at their reorder point into one automatic draft, once", async () => {
    const s = await setup()
    await receiveStock(s.ctx, s.beans.id, { locationId: s.wh.id, quantity: "8" })
    await issueStock(s.ctx, s.beans.id, { locationId: s.wh.id, quantity: "4", reason: "used" })
    await Promise.all(Array.from({ length: 4 }, () => requestLowStock(s.org.orgId, s.beans.id)))
    const drafts = await db
      .select()
      .from(purchaseRequisition)
      .where(
        and(
          eq(purchaseRequisition.orgId, s.org.orgId),
          eq(purchaseRequisition.source, "low_stock"),
        ),
      )
    expect(drafts).toHaveLength(1)
    const lines = await db
      .select()
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, drafts[0]!.id))
    // Reorder quantity 20, above the supplier's minimum of 10.
    expect(lines.map((l) => [l.productId, l.quantityMilli, l.supplierId])).toEqual([
      [s.beans.id, 20_000, s.acme.id],
    ])
    expect(drafts[0]?.estimatedTotalCents).toBe(20 * 950)

    // Switched off: nothing.
    await setFeatures(s.ctx, { purchasing: { autoRequestOnLowStock: false } })
    await db
      .update(purchaseRequisition)
      .set({ status: "cancelled" })
      .where(eq(purchaseRequisition.id, drafts[0]!.id))
    expect(await requestLowStock(s.org.orgId, s.beans.id)).toBeNull()
    // Already on an open order: nothing.
    await setFeatures(s.ctx, { purchasing: { autoRequestOnLowStock: true } })
    await sentOrder(s, "20")
    expect(await requestLowStock(s.org.orgId, s.beans.id)).toBeNull()
  })
})

describe("purchase orders", () => {
  it("can be required to come from a request", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { purchasing: { requireRequest: true } })
    await expect(
      createOrder(s.ctx, {
        supplierId: s.acme.id,
        orderDate: today(),
        currency: "USD",
        lines: [{ productId: s.beans.id, quantity: "1" }],
      }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it("waits for approval when a rule says so, and is fixed once submitted", async () => {
    const s = await setup()
    subscribe("purchasing.settle-order", "approval.decided", async (e) => {
      if (e.payload.docType === "purchase_order")
        await settleOrder(
          e.orgId,
          e.payload.docId,
          e.payload.approved,
          e.actorId,
          e.payload.requestId,
        )
    })
    await createRule(s.ctx, {
      docType: "purchase_order",
      name: "Over 100",
      minAmount: "100",
      currency: "USD",
      steps: [{ approverType: "user", approverUserId: s.staff.id }],
    })
    const po = await createOrder(s.ctx, {
      supplierId: s.acme.id,
      locationId: s.wh.id,
      orderDate: today(),
      currency: "USD",
      lines: [{ productId: s.beans.id, quantity: "20" }],
    })
    expect((await submitOrder(s.ctx, po.id)).status).toBe("pending_approval")
    await expect(markOrderSent(s.ctx, po.id)).rejects.toMatchObject({ status: 409 })
    // Lines can't change outside draft, even with direct SQL.
    await expect(
      db
        .update(purchaseOrderLine)
        .set({ unitCostCents: 1 })
        .where(eq(purchaseOrderLine.purchaseOrderId, po.id)),
    ).rejects.toThrow()
    const { approval } = (await getOrder(s.org.orgId, po.id))!
    await decide(s.staffCtx, approval!.id, { approved: true })
    await dispatchPending({ orgId: s.org.orgId })
    expect((await markOrderSent(s.ctx, po.id)).status).toBe("sent")
  })
})

describe("receiving", () => {
  it("stocks accepted goods at cost, part by part, within tolerance", async () => {
    const s = await setup()
    const po = await sentOrder(s, "10")
    const line = po.lines[0]!
    await receiveGoods(s.ctx, po.id, {
      locationId: s.wh.id,
      receivedOn: today(),
      lines: [{ lineId: line.id, accepted: "4" }],
    })
    expect(await onHand(s.beans.id)).toBe(4000)
    let view = (await getOrder(s.org.orgId, po.id))!
    expect(view.status).toBe("partially_received")
    // The product's cost follows the last purchase.
    const [p] = await db.select().from(product).where(eq(product.id, s.beans.id))
    expect(p?.costCents).toBe(950)
    // No tolerance: can't take more than is due.
    await expect(
      receiveGoods(s.ctx, po.id, {
        locationId: s.wh.id,
        receivedOn: today(),
        lines: [{ lineId: line.id, accepted: "7" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    await setFeatures(s.ctx, { purchasing: { overReceiptPercent: 10 } })
    await receiveGoods(s.ctx, po.id, {
      locationId: s.wh.id,
      receivedOn: today(),
      lines: [{ lineId: line.id, accepted: "7" }],
    })
    view = (await getOrder(s.org.orgId, po.id))!
    expect(view.status).toBe("received")
    expect(view.receipts).toHaveLength(2)
    expect(await onHand(s.beans.id)).toBe(11000)
    // Received orders take no more.
    await closeOrder(s.ctx, po.id)
    await expect(
      receiveGoods(s.ctx, po.id, {
        locationId: s.wh.id,
        receivedOn: today(),
        lines: [{ lineId: line.id, accepted: "1" }],
      }),
    ).rejects.toMatchObject({ status: 409 })
    // Receipts are append-only.
    await expect(db.update(goodsReceiptLine).set({ acceptedMilli: 1 })).rejects.toThrow()
    await expect(
      db.delete(goodsReceipt).where(eq(goodsReceipt.purchaseOrderId, po.id)),
    ).rejects.toThrow()
  })

  it("takes deliveries only in full when partial receipts are off", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { purchasing: { partialReceipts: false } })
    const po = await sentOrder(s, "10", true)
    const [beans, cups] = po.lines
    await expect(
      receiveGoods(s.ctx, po.id, {
        locationId: s.wh.id,
        receivedOn: today(),
        lines: [{ lineId: beans!.id, accepted: "10" }],
      }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Paper cups") })
    await receiveGoods(s.ctx, po.id, {
      locationId: s.wh.id,
      receivedOn: today(),
      lines: [
        { lineId: beans!.id, accepted: "10" },
        { lineId: cups!.id, accepted: "100" },
      ],
    })
    expect((await getOrder(s.org.orgId, po.id))?.status).toBe("received")
  })

  it("records rejected goods with quality checks on, without stocking them", async () => {
    const s = await setup()
    const po = await sentOrder(s, "10")
    const line = po.lines[0]!
    await expect(
      receiveGoods(s.ctx, po.id, {
        locationId: s.wh.id,
        receivedOn: today(),
        lines: [{ lineId: line.id, accepted: "8", rejected: "2", rejectReason: "Torn bags" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    await setFeatures(s.ctx, { purchasing: { receivingQc: true } })
    await expect(
      receiveGoods(s.ctx, po.id, {
        locationId: s.wh.id,
        receivedOn: today(),
        lines: [{ lineId: line.id, accepted: "8", rejected: "2" }],
      }),
    ).rejects.toMatchObject({ fieldErrors: { "lines.0.rejectReason": expect.any(String) } })
    await receiveGoods(s.ctx, po.id, {
      locationId: s.wh.id,
      receivedOn: today(),
      lines: [{ lineId: line.id, accepted: "8", rejected: "2", rejectReason: "Torn bags" }],
    })
    expect(await onHand(s.beans.id)).toBe(8000)
    const view = (await getOrder(s.org.orgId, po.id))!
    // Rejected goods are still due.
    expect(view.status).toBe("partially_received")
    expect(view.lines[0]).toMatchObject({ acceptedMilli: 8000, rejectedMilli: 2000 })

    // Return the rejected bags (no stock change) and one stocked bag (stock down).
    await expect(
      returnToSupplier(s.ctx, po.id, {
        reason: "Damaged",
        lines: [{ lineId: line.id, rejected: "3" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      returnToSupplier(s.ctx, po.id, {
        reason: "Damaged",
        lines: [{ lineId: line.id, fromStock: "1" }],
      }),
    ).rejects.toMatchObject({ fieldErrors: { locationId: expect.any(String) } })
    const ret = await returnToSupplier(s.ctx, po.id, {
      reason: "Damaged in transit",
      locationId: s.wh.id,
      lines: [{ lineId: line.id, rejected: "2", fromStock: "1" }],
    })
    expect(ret.totalCents).toBe(3 * 950)
    expect(await onHand(s.beans.id)).toBe(7000)
    await expect(
      returnToSupplier(s.ctx, po.id, {
        reason: "Again",
        lines: [{ lineId: line.id, rejected: "1" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    // Nothing left to cancel once goods arrived.
    await expect(cancelOrder(s.ctx, po.id, "Changed mind")).rejects.toMatchObject({ status: 409 })
  })

  it("can't take in more than ordered, however many deliveries race", async () => {
    const s = await setup()
    const po = await sentOrder(s, "5")
    const line = po.lines[0]!
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        receiveGoods(s.ctx, po.id, {
          locationId: s.wh.id,
          receivedOn: today(),
          lines: [{ lineId: line.id, accepted: "1" }],
        }),
      ),
    )
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5)
    expect(await onHand(s.beans.id)).toBe(5000)
  })

  it("records one receipt for the same key, even sent at once", async () => {
    const s = await setup()
    const po = await sentOrder(s, "10")
    const line = po.lines[0]!
    const input = {
      locationId: s.wh.id,
      receivedOn: today(),
      idempotencyKey: "delivery-0001",
      lines: [{ lineId: line.id, accepted: "3" }],
    }
    const [a, b] = await Promise.all([
      receiveGoods(s.ctx, po.id, input),
      receiveGoods(s.ctx, po.id, input),
    ])
    expect(a.receipt.id).toBe(b.receipt.id)
    expect(await onHand(s.beans.id)).toBe(3000)
    const [{ n } = { n: 0 }] = await db
      .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
      .from(goodsReceipt)
      .where(eq(goodsReceipt.purchaseOrderId, po.id))
    expect(n).toBe(1)
  })

  it("keeps other organizations out", async () => {
    const s = await setup()
    const po = await sentOrder(s, "10")
    const other = await newOrgOwner("Other")
    const octx = ctxOf(other.orgId, other)
    await expect(
      receiveGoods(octx, po.id, {
        locationId: s.wh.id,
        receivedOn: today(),
        lines: [{ lineId: po.lines[0]!.id, accepted: "1" }],
      }),
    ).rejects.toMatchObject({ status: 404 })
    expect(await getOrder(other.orgId, po.id)).toBeNull()
    await expect(
      createOrder(octx, {
        supplierId: s.acme.id,
        orderDate: today(),
        currency: "USD",
        lines: [{ description: "x", quantity: "1" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    const [count] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(purchaseOrder)
      .where(eq(purchaseOrder.orgId, other.orgId))
    expect(Number(count?.n)).toBe(0)
  })
})
