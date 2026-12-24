import "server-only"

import {
  approvalFor,
  cancelApproval,
  matchesDecision,
  submitForApproval,
} from "@templates/approvals"
import { audit } from "@templates/audit"
import { db, type TableParams, tableWindow } from "@templates/db"
import {
  customer,
  goodsReceipt,
  goodsReceiptLine,
  location,
  type PurchaseOrder,
  product,
  purchaseOrder,
  purchaseOrderLine,
  purchaseRequisition,
  purchaseRequisitionLine,
  purchaseReturn,
  purchaseReturnLine,
  supplierBill,
  supplierQuote,
  supplierQuoteLine,
  user,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  formatMoney,
  lineTotal,
  type OrderInput,
  orderInputSchema,
  type PurchaseOrderStatus,
  quotesNeeded,
} from "./definitions"
import {
  conflict,
  type Db,
  invalid,
  isUuid,
  listPrice,
  nextNumber,
  notFound,
  ownLocation,
  ownProduct,
  ownSupplier,
  type PurchasingContext,
  parse,
  type Tx,
} from "./shared"

type NewLine = {
  productId: string | null
  description: string
  unit: string
  quantityMilli: number
  unitCostCents: number
  requisitionLineId?: string | null
}

async function prepareLines(
  t: Db,
  orgId: string,
  supplierId: string,
  currency: string,
  input: OrderInput["lines"],
) {
  const v = parse(orderInputSchema.shape.lines, input)
  const out: NewLine[] = []
  for (const [i, l] of v.entries()) {
    let description = l.description ?? ""
    let unit = l.unit ?? "pcs"
    let cost = l.unitCost
    if (l.productId) {
      const p = await ownProduct(t, orgId, l.productId, `lines.${i}.productId`)
      description ||= p.name
      unit = p.unit
      if (!cost) {
        const price = await listPrice(t, orgId, supplierId, p.id)
        cost =
          price && price.currency === currency
            ? price.unitCostCents
            : p.currency === currency
              ? p.costCents
              : 0
      }
    }
    out.push({
      productId: l.productId,
      description: description.slice(0, 300),
      unit,
      quantityMilli: l.quantity,
      unitCostCents: cost,
    })
  }
  return out
}

async function insertOrder(
  tx: Tx,
  ctx: PurchasingContext,
  o: {
    supplierId: string
    locationId: string | null
    orderDate: string
    expectedOn: string | null
    currency: string
    notes: string | null
    requisitionId?: string | null
    quoteId?: string | null
    paymentTermsDays: number
  },
  lines: NewLine[],
) {
  const subtotal = lines.reduce((n, l) => n + lineTotal(l.quantityMilli, l.unitCostCents), 0)
  const [po] = await tx
    .insert(purchaseOrder)
    .values({
      orgId: ctx.orgId,
      number: await nextNumber(tx, ctx.orgId, "order"),
      ...o,
      subtotalCents: subtotal,
      totalCents: subtotal,
      createdBy: ctx.user.id,
    })
    .returning()
  if (!po) throw new Error("insert failed")
  await tx.insert(purchaseOrderLine).values(
    lines.map((l, position) => ({
      orgId: ctx.orgId,
      purchaseOrderId: po.id,
      position,
      productId: l.productId,
      description: l.description,
      unit: l.unit,
      quantityMilli: l.quantityMilli,
      unitCostCents: l.unitCostCents,
      lineTotalCents: lineTotal(l.quantityMilli, l.unitCostCents),
      requisitionLineId: l.requisitionLineId ?? null,
    })),
  )
  return po
}

const today = () => new Date().toISOString().slice(0, 10)

/**
 * A purchase order straight to a supplier. Refused when the business
 * requires every order to come from an approved request.
 */
export async function createOrder(ctx: PurchasingContext, input: OrderInput) {
  const f = await getFeatures(ctx.orgId)
  if (f.purchasing.requireRequest)
    throw conflict("Orders come from approved purchase requests here. Start with a request.")
  const v = parse(orderInputSchema, input)
  return db.transaction(async (tx) => {
    const s = await ownSupplier(tx, ctx.orgId, v.supplierId)
    if (v.locationId) await ownLocation(tx, ctx.orgId, v.locationId)
    const lines = await prepareLines(tx, ctx.orgId, s.id, v.currency, input.lines)
    return insertOrder(
      tx,
      ctx,
      {
        supplierId: s.id,
        locationId: v.locationId,
        orderDate: v.orderDate,
        expectedOn: v.expectedOn,
        currency: v.currency,
        notes: v.notes,
        paymentTermsDays: s.paymentTermsDays,
      },
      lines,
    )
  })
}

async function lockOrder(tx: Tx, orgId: string, id: string) {
  if (!isUuid(id)) throw notFound()
  const [po] = await tx
    .select()
    .from(purchaseOrder)
    .where(and(eq(purchaseOrder.id, id), eq(purchaseOrder.orgId, orgId)))
    .for("update")
  if (!po) throw notFound()
  return po
}

/** Drafts only. Lines from a request keep their link when the product matches. */
export async function updateOrder(ctx: PurchasingContext, id: string, input: OrderInput) {
  const v = parse(orderInputSchema, input)
  await db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, id)
    if (po.status !== "draft") throw conflict("Only a draft order can be changed.")
    if (po.requisitionId && v.supplierId !== po.supplierId)
      throw invalid({
        supplierId: "An order from a request keeps its supplier. Cancel it and order again.",
      })
    const s = await ownSupplier(tx, ctx.orgId, v.supplierId)
    if (v.locationId) await ownLocation(tx, ctx.orgId, v.locationId)
    const lines = await prepareLines(tx, ctx.orgId, s.id, v.currency, input.lines)
    const before = await tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, id))
    for (const l of lines)
      l.requisitionLineId =
        before.find((b) => b.productId && b.productId === l.productId)?.requisitionLineId ?? null
    await tx.delete(purchaseOrderLine).where(eq(purchaseOrderLine.purchaseOrderId, id))
    const subtotal = lines.reduce((n, l) => n + lineTotal(l.quantityMilli, l.unitCostCents), 0)
    await tx
      .update(purchaseOrder)
      .set({
        supplierId: s.id,
        locationId: v.locationId,
        orderDate: v.orderDate,
        expectedOn: v.expectedOn,
        currency: v.currency,
        notes: v.notes,
        subtotalCents: subtotal,
        totalCents: subtotal,
        paymentTermsDays: s.paymentTermsDays,
      })
      .where(eq(purchaseOrder.id, id))
    await tx.insert(purchaseOrderLine).values(
      lines.map((l, position) => ({
        orgId: ctx.orgId,
        purchaseOrderId: id,
        position,
        productId: l.productId,
        description: l.description,
        unit: l.unit,
        quantityMilli: l.quantityMilli,
        unitCostCents: l.unitCostCents,
        lineTotalCents: lineTotal(l.quantityMilli, l.unitCostCents),
        requisitionLineId: l.requisitionLineId ?? null,
      })),
    )
    await syncRequestStatus(tx, po.requisitionId)
  })
}

/** A request is "ordered" while every line is on an order; otherwise back to "approved". */
async function syncRequestStatus(tx: Tx, requisitionId: string | null) {
  if (!requisitionId) return
  const [r] = await tx
    .select()
    .from(purchaseRequisition)
    .where(eq(purchaseRequisition.id, requisitionId))
    .for("update")
  if (!r || !["approved", "ordered"].includes(r.status)) return
  const [{ open } = { open: 0 }] = await tx
    .select({ open: sql<number>`count(*)::int`.mapWith(Number) })
    .from(purchaseRequisitionLine)
    .leftJoin(
      purchaseOrderLine,
      eq(purchaseOrderLine.requisitionLineId, purchaseRequisitionLine.id),
    )
    .where(
      and(
        eq(purchaseRequisitionLine.requisitionId, requisitionId),
        sql`${purchaseOrderLine.id} is null`,
      ),
    )
  const status = open === 0 ? "ordered" : "approved"
  if (status !== r.status)
    await tx.update(purchaseRequisition).set({ status }).where(eq(purchaseRequisition.id, r.id))
}

/**
 * Turns an approved request into draft purchase orders. With a chosen quote:
 * one order to that supplier at the quoted prices. Without: one order per
 * supplier on the lines (or each product's preferred supplier), at the
 * estimated or list prices. Refused when quotes are needed but none is chosen.
 */
export async function ordersFromRequest(
  ctx: PurchasingContext,
  requestId: string,
  opts: { locationId?: string | null } = {},
) {
  if (!isUuid(requestId)) throw notFound()
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(purchaseRequisition)
      .where(and(eq(purchaseRequisition.id, requestId), eq(purchaseRequisition.orgId, ctx.orgId)))
      .for("update")
    if (!r) throw notFound()
    if (r.status !== "approved") throw conflict("Only an approved request can be ordered.")
    if (opts.locationId) await ownLocation(tx, ctx.orgId, opts.locationId)
    const lines = (
      await tx
        .select({
          l: purchaseRequisitionLine,
          ordered: purchaseOrderLine.id,
          preferred: product.preferredSupplierId,
        })
        .from(purchaseRequisitionLine)
        .leftJoin(
          purchaseOrderLine,
          eq(purchaseOrderLine.requisitionLineId, purchaseRequisitionLine.id),
        )
        .leftJoin(product, eq(product.id, purchaseRequisitionLine.productId))
        .where(eq(purchaseRequisitionLine.requisitionId, requestId))
        .orderBy(asc(purchaseRequisitionLine.position))
    ).filter((x) => !x.ordered)
    if (!lines.length) throw conflict("Everything on this request is already ordered.")

    const [chosen] = await tx
      .select()
      .from(supplierQuote)
      .where(and(eq(supplierQuote.requisitionId, requestId), eq(supplierQuote.status, "chosen")))
    const f = await getFeatures(ctx.orgId, tx)
    if (!chosen && quotesNeeded(f.purchasing, r.estimatedTotalCents))
      throw conflict("This request needs supplier quotes. Add them and choose one first.")

    const groups = new Map<string, NewLine[]>()
    let quotePrices = new Map<string, number>()
    if (chosen) {
      quotePrices = new Map(
        (
          await tx.select().from(supplierQuoteLine).where(eq(supplierQuoteLine.quoteId, chosen.id))
        ).map((q) => [q.requisitionLineId, q.unitCostCents]),
      )
    }
    const missing: string[] = []
    for (const { l, preferred } of lines) {
      const supplierId = chosen?.supplierId ?? l.supplierId ?? preferred
      if (!supplierId) {
        missing.push(l.description)
        continue
      }
      let cost = chosen ? (quotePrices.get(l.id) ?? l.estUnitCostCents) : l.estUnitCostCents
      if (!chosen && !cost && l.productId) {
        const price = await listPrice(tx, ctx.orgId, supplierId, l.productId)
        if (price && price.currency === r.currency) cost = price.unitCostCents
      }
      const list = groups.get(supplierId) ?? []
      list.push({
        productId: l.productId,
        description: l.description,
        unit: l.unit,
        quantityMilli: l.quantityMilli,
        unitCostCents: cost,
        requisitionLineId: l.id,
      })
      groups.set(supplierId, list)
    }
    if (missing.length)
      throw conflict(
        `Choose a supplier for: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}.`,
      )

    const created: PurchaseOrder[] = []
    for (const [supplierId, group] of groups) {
      const s = await ownSupplier(tx, ctx.orgId, supplierId)
      created.push(
        await insertOrder(
          tx,
          ctx,
          {
            supplierId,
            locationId: opts.locationId ?? null,
            orderDate: today(),
            expectedOn: null,
            currency: r.currency,
            notes: `From ${r.number}: ${r.title}`.slice(0, 2000),
            requisitionId: r.id,
            quoteId: chosen?.id ?? null,
            paymentTermsDays: s.paymentTermsDays,
          },
          group,
        ),
      )
    }
    await syncRequestStatus(tx, r.id)
    return created
  })
}

async function approveOrder(tx: Tx, po: PurchaseOrder, actorId: string | null) {
  const [done] = await tx
    .update(purchaseOrder)
    .set({ status: "approved", approvedAt: new Date() })
    .where(
      and(
        eq(purchaseOrder.id, po.id),
        inArray(purchaseOrder.status, ["draft", "pending_approval"]),
      ),
    )
    .returning()
  if (!done) return null
  await emit(tx, {
    orgId: po.orgId,
    type: "purchase_order.approved",
    payload: {
      purchaseOrderId: po.id,
      supplierId: po.supplierId,
      totalCents: po.totalCents,
      currency: po.currency,
    },
    ref: { type: "purchase_order", id: po.id },
    actorId,
  })
  return done
}

/** Asks for approval of a draft order; approved at once when no rule applies. */
export async function submitOrder(ctx: PurchasingContext, id: string) {
  return db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, id)
    if (po.status !== "draft") throw conflict("This order has already been submitted.")
    if (!po.locationId) throw invalid({ locationId: "Choose where the goods will be received" })
    const supplier = await ownSupplier(tx, ctx.orgId, po.supplierId)
    const approval = await submitForApproval(
      ctx,
      {
        docType: "purchase_order",
        docId: po.id,
        title: `${po.number} · ${supplier.name}`.slice(0, 200),
        link: `/purchasing/orders/${po.id}`,
        amountCents: po.totalCents,
        currency: po.currency,
      },
      tx,
    )
    if (approval.status === "approved") return (await approveOrder(tx, po, ctx.user.id)) ?? po
    const [row] = await tx
      .update(purchaseOrder)
      .set({ status: "pending_approval" })
      .where(eq(purchaseOrder.id, id))
      .returning()
    return row ?? po
  })
}

/** Approval outcome. Rejected orders go back to draft to be fixed or cancelled. Safe to run twice. */
export async function settleOrder(
  orgId: string,
  id: string,
  approved: boolean,
  actorId: string | null,
  requestId?: string,
) {
  return db.transaction(async (tx) => {
    const po = await lockOrder(tx, orgId, id).catch(() => null)
    if (!po || po.status !== "pending_approval") return null
    if (
      !(await matchesDecision(
        tx,
        orgId,
        {
          docType: "purchase_order",
          docId: po.id,
          amountCents: po.totalCents,
          currency: po.currency,
        },
        { requestId, approved, actorId },
      ))
    )
      return null
    if (approved) return approveOrder(tx, po, actorId)
    const [row] = await tx
      .update(purchaseOrder)
      .set({ status: "draft" })
      .where(eq(purchaseOrder.id, id))
      .returning()
    return row ?? null
  })
}

/** Marks an approved order as sent to the supplier. */
export async function markOrderSent(ctx: PurchasingContext, id: string) {
  const po = await db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, id)
    if (po.status !== "approved") throw conflict("Only an approved order can be sent.")
    const [row] = await tx
      .update(purchaseOrder)
      .set({ status: "sent", sentAt: new Date() })
      .where(eq(purchaseOrder.id, id))
      .returning()
    await emit(tx, {
      orgId: ctx.orgId,
      type: "purchase_order.sent",
      payload: { purchaseOrderId: po.id, supplierId: po.supplierId },
      ref: { type: "purchase_order", id: po.id },
      actorId: ctx.user.id,
    })
    return row ?? po
  })
  await audit(
    ctx,
    "purchase_order.sent",
    `Sent ${po.number} (${formatMoney(po.totalCents, po.currency)})`,
    {
      target: { type: "purchase_order", id },
    },
  )
  return po
}

/**
 * Cancels an order nothing has arrived for. Its request lines are freed, so
 * the request can be ordered again.
 */
export async function cancelOrder(ctx: PurchasingContext, id: string, reason: string) {
  const why = reason.trim().slice(0, 500)
  if (!why) throw invalid({ reason: "Say why" })
  const po = await db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, id)
    if (["received", "closed", "cancelled"].includes(po.status))
      throw conflict(`This order is ${po.status.replace("_", " ")}.`)
    const [arrived] = await tx
      .select({ id: purchaseOrderLine.id })
      .from(purchaseOrderLine)
      .where(
        and(
          eq(purchaseOrderLine.purchaseOrderId, id),
          sql`${purchaseOrderLine.acceptedMilli} + ${purchaseOrderLine.rejectedMilli} > 0`,
        ),
      )
      .limit(1)
    if (arrived) throw conflict("Goods have arrived for this order. Close it instead.")
    // Bill creation holds a shared lock on the same order. An invoice may
    // arrive before the shipment, including an already-paid two-way bill.
    const [bill] = await tx
      .select({ id: supplierBill.id })
      .from(supplierBill)
      .where(
        and(
          eq(supplierBill.orgId, ctx.orgId),
          eq(supplierBill.purchaseOrderId, id),
          sql`${supplierBill.status}<>'void'`,
        ),
      )
      .limit(1)
    if (bill) throw conflict("Resolve the linked supplier bills before cancelling this order.")
    await tx
      .update(purchaseOrder)
      .set({ status: "cancelled", cancelReason: why, closedAt: new Date() })
      .where(eq(purchaseOrder.id, id))
    await tx
      .update(purchaseOrderLine)
      .set({ requisitionLineId: null })
      .where(eq(purchaseOrderLine.purchaseOrderId, id))
    await cancelApproval(ctx.orgId, "purchase_order", id, tx)
    await syncRequestStatus(tx, po.requisitionId)
    return po
  })
  await audit(ctx, "purchase_order.cancelled", `Cancelled ${po.number}: ${why}`, {
    target: { type: "purchase_order", id },
  })
}

/** Ends an order: what arrived is all that's coming (a short delivery is accepted). */
export async function closeOrder(ctx: PurchasingContext, id: string) {
  const po = await db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, id)
    if (!["partially_received", "received"].includes(po.status))
      throw conflict("Only an order that has received goods can be closed. Cancel it otherwise.")
    await tx
      .update(purchaseOrder)
      .set({ status: "closed", closedAt: new Date() })
      .where(eq(purchaseOrder.id, id))
    return po
  })
  await audit(ctx, "purchase_order.closed", `Closed ${po.number}`, {
    target: { type: "purchase_order", id },
  })
}

/** Deletes a draft. Its request lines are freed. */
export async function deleteOrder(ctx: PurchasingContext, id: string) {
  await db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, id)
    if (po.status !== "draft")
      throw conflict("Only a draft order can be deleted. Cancel it instead.")
    await tx.delete(purchaseOrder).where(eq(purchaseOrder.id, id))
    await syncRequestStatus(tx, po.requisitionId)
  })
}

// ---------- Reading ----------

export async function listOrders(
  orgId: string,
  opts: {
    table?: TableParams
    status?: PurchaseOrderStatus | PurchaseOrderStatus[]
    supplierId?: string
    limit?: number
  } = {},
) {
  const pagination = tableWindow(
    opts.table,
    {
      number: purchaseOrder.number,
      supplier: customer.name,
      expected: purchaseOrder.expectedOn,
      total: purchaseOrder.totalCents,
      status: purchaseOrder.status,
    },
    [purchaseOrder.number, customer.name],
    opts.limit,
  )
  const statuses = opts.status ? (Array.isArray(opts.status) ? opts.status : [opts.status]) : null
  return db
    .select({ ...pagination.count, po: purchaseOrder, supplierName: customer.name })
    .from(purchaseOrder)
    .innerJoin(customer, eq(customer.id, purchaseOrder.supplierId))
    .where(
      and(
        pagination.search,
        eq(purchaseOrder.orgId, orgId),
        statuses ? inArray(purchaseOrder.status, statuses) : undefined,
        opts.supplierId && isUuid(opts.supplierId)
          ? eq(purchaseOrder.supplierId, opts.supplierId)
          : undefined,
      ),
    )
    .orderBy(...pagination.order(desc(purchaseOrder.createdAt), desc(purchaseOrder.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
}

/** An order with its lines, deliveries, returns and approval trail. */
export async function getOrder(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({
      po: purchaseOrder,
      supplierName: customer.name,
      supplierEmail: customer.email,
      supplierAddress: customer.address,
      locationName: location.name,
      requestNumber: purchaseRequisition.number,
      createdByName: user.name,
    })
    .from(purchaseOrder)
    .innerJoin(customer, eq(customer.id, purchaseOrder.supplierId))
    .leftJoin(location, eq(location.id, purchaseOrder.locationId))
    .leftJoin(purchaseRequisition, eq(purchaseRequisition.id, purchaseOrder.requisitionId))
    .leftJoin(user, eq(user.id, purchaseOrder.createdBy))
    .where(and(eq(purchaseOrder.id, id), eq(purchaseOrder.orgId, orgId)))
  if (!row) return null
  const [lines, receipts, receiptLines, returns, returnLines, approval] = await Promise.all([
    db
      .select({ l: purchaseOrderLine, sku: product.sku })
      .from(purchaseOrderLine)
      .leftJoin(product, eq(product.id, purchaseOrderLine.productId))
      .where(eq(purchaseOrderLine.purchaseOrderId, id))
      .orderBy(asc(purchaseOrderLine.position)),
    db
      .select({ r: goodsReceipt, byName: user.name, locationName: location.name })
      .from(goodsReceipt)
      .leftJoin(user, eq(user.id, goodsReceipt.receivedBy))
      .leftJoin(location, eq(location.id, goodsReceipt.locationId))
      .where(and(eq(goodsReceipt.purchaseOrderId, id), eq(goodsReceipt.orgId, orgId)))
      .orderBy(asc(goodsReceipt.createdAt)),
    db
      .select()
      .from(goodsReceiptLine)
      .innerJoin(goodsReceipt, eq(goodsReceipt.id, goodsReceiptLine.receiptId))
      .where(eq(goodsReceipt.purchaseOrderId, id)),
    db
      .select({ r: purchaseReturn, byName: user.name })
      .from(purchaseReturn)
      .leftJoin(user, eq(user.id, purchaseReturn.createdBy))
      .where(and(eq(purchaseReturn.purchaseOrderId, id), eq(purchaseReturn.orgId, orgId)))
      .orderBy(asc(purchaseReturn.createdAt)),
    db
      .select()
      .from(purchaseReturnLine)
      .innerJoin(purchaseReturn, eq(purchaseReturn.id, purchaseReturnLine.returnId))
      .where(eq(purchaseReturn.purchaseOrderId, id)),
    approvalFor(orgId, "purchase_order", id),
  ])
  return {
    ...row.po,
    supplierName: row.supplierName,
    supplierEmail: row.supplierEmail,
    supplierAddress: row.supplierAddress,
    locationName: row.locationName,
    requestNumber: row.requestNumber,
    createdByName: row.createdByName,
    lines: lines.map(({ l, sku }) => ({ ...l, sku })),
    receipts: receipts.map(({ r, byName, locationName }) => ({
      ...r,
      byName,
      locationName,
      lines: receiptLines
        .filter((x) => x.goods_receipt_line.receiptId === r.id)
        .map((x) => x.goods_receipt_line),
    })),
    returns: returns.map(({ r, byName }) => ({
      ...r,
      byName,
      lines: returnLines
        .filter((x) => x.purchase_return_line.returnId === r.id)
        .map((x) => x.purchase_return_line),
    })),
    approval,
  }
}

/** Counts for the purchasing overview. */
export async function purchasingSummary(orgId: string) {
  const rows = await db
    .select({ status: purchaseOrder.status, n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(purchaseOrder)
    .where(eq(purchaseOrder.orgId, orgId))
    .groupBy(purchaseOrder.status)
  const reqs = await db
    .select({ status: purchaseRequisition.status, n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(purchaseRequisition)
    .where(eq(purchaseRequisition.orgId, orgId))
    .groupBy(purchaseRequisition.status)
  const n = (list: { status: string; n: number }[], ...s: string[]) =>
    list.filter((r) => s.includes(r.status)).reduce((a, r) => a + r.n, 0)
  return {
    requestsWaiting: n(reqs, "submitted"),
    requestsToOrder: n(reqs, "approved"),
    draftRequests: n(reqs, "draft"),
    draftOrders: n(rows, "draft"),
    ordersWaiting: n(rows, "pending_approval"),
    toSend: n(rows, "approved"),
    toReceive: n(rows, "approved", "sent", "partially_received"),
  }
}
