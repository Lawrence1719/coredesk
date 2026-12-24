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
  hrDepartment,
  type PurchaseRequisition,
  product,
  purchaseOrder,
  purchaseOrderLine,
  purchaseRequisition,
  purchaseRequisitionLine,
  stockLevel,
  supplierQuote,
  supplierQuoteLine,
  user,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { suggestedOrder } from "@templates/inventory/definitions"
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm"

import {
  lineTotal,
  quotesNeeded,
  type RequestInput,
  type RequisitionStatus,
  requestInputSchema,
} from "./definitions"
import {
  conflict,
  type Db,
  forbidden,
  invalid,
  isUuid,
  listPrice,
  nextNumber,
  notFound,
  ownDepartment,
  ownProduct,
  ownSupplier,
  type PurchasingContext,
  parse,
  pgCode,
  type Tx,
} from "./shared"

type Line = {
  productId: string | null
  description: string
  unit: string
  quantityMilli: number
  estUnitCostCents: number
  supplierId: string | null
}

/** Checks a request's references and fills in product details and estimates. */
async function prepare(t: Db, orgId: string, input: RequestInput) {
  const v = parse(requestInputSchema, input)
  if (v.departmentId) await ownDepartment(t, orgId, v.departmentId)
  const seen = new Set<string>()
  const lines: Line[] = []
  for (const [i, l] of v.lines.entries()) {
    let description = l.description ?? ""
    let unit = l.unit ?? "pcs"
    let est = l.estUnitCost
    let supplierId = l.supplierId
    if (supplierId) await ownSupplier(t, orgId, supplierId, `lines.${i}.supplierId`)
    if (l.productId) {
      if (seen.has(l.productId))
        throw invalid({ [`lines.${i}.productId`]: "This product is already on the request" })
      seen.add(l.productId)
      const p = await ownProduct(t, orgId, l.productId, `lines.${i}.productId`)
      description ||= p.name
      unit = p.unit
      supplierId ??= p.preferredSupplierId
      if (!est) {
        const price = supplierId ? await listPrice(t, orgId, supplierId, p.id) : null
        est =
          price && price.currency === v.currency
            ? price.unitCostCents
            : p.currency === v.currency
              ? p.costCents
              : 0
      }
    }
    lines.push({
      productId: l.productId,
      description: description.slice(0, 300),
      unit,
      quantityMilli: l.quantity,
      estUnitCostCents: est,
      supplierId,
    })
  }
  const total = lines.reduce((n, l) => n + lineTotal(l.quantityMilli, l.estUnitCostCents), 0)
  return { v, lines, total }
}

async function writeLines(tx: Tx, orgId: string, requisitionId: string, lines: Line[]) {
  await tx
    .delete(purchaseRequisitionLine)
    .where(
      and(
        eq(purchaseRequisitionLine.requisitionId, requisitionId),
        eq(purchaseRequisitionLine.orgId, orgId),
      ),
    )
  if (lines.length)
    await tx
      .insert(purchaseRequisitionLine)
      .values(lines.map((l, position) => ({ orgId, requisitionId, position, ...l })))
}

export async function createRequest(ctx: PurchasingContext, input: RequestInput) {
  const row = await db.transaction(async (tx) => {
    const { v, lines, total } = await prepare(tx, ctx.orgId, input)
    const [r] = await tx
      .insert(purchaseRequisition)
      .values({
        orgId: ctx.orgId,
        number: await nextNumber(tx, ctx.orgId, "request"),
        title: v.title,
        reason: v.reason,
        departmentId: v.departmentId,
        neededBy: v.neededBy,
        currency: v.currency,
        estimatedTotalCents: total,
        requestedBy: ctx.user.id,
      })
      .returning()
    if (!r) throw new Error("insert failed")
    await writeLines(tx, ctx.orgId, r.id, lines)
    return r
  })
  return row
}

async function lockRequest(tx: Tx, orgId: string, id: string) {
  if (!isUuid(id)) throw notFound()
  const [r] = await tx
    .select()
    .from(purchaseRequisition)
    .where(and(eq(purchaseRequisition.id, id), eq(purchaseRequisition.orgId, orgId)))
    .for("update")
  if (!r) throw notFound()
  return r
}

/** Only drafts change. The person who asked, or someone who manages purchasing. */
export async function updateRequest(
  ctx: PurchasingContext,
  id: string,
  input: RequestInput,
  opts: { canManage: boolean },
) {
  return db.transaction(async (tx) => {
    const r = await lockRequest(tx, ctx.orgId, id)
    mayEdit(ctx, r, opts)
    if (r.status !== "draft") throw conflict("Only a draft request can be changed.")
    const { v, lines, total } = await prepare(tx, ctx.orgId, input)
    await tx
      .update(purchaseRequisition)
      .set({
        title: v.title,
        reason: v.reason,
        departmentId: v.departmentId,
        neededBy: v.neededBy,
        currency: v.currency,
        estimatedTotalCents: total,
        // Whoever takes over an automatic draft becomes the requester.
        requestedBy: r.requestedBy ?? ctx.user.id,
      })
      .where(eq(purchaseRequisition.id, id))
    await writeLines(tx, ctx.orgId, id, lines)
  })
}

function mayEdit(ctx: PurchasingContext, r: PurchaseRequisition, opts: { canManage: boolean }) {
  if (r.requestedBy && r.requestedBy !== ctx.user.id && !opts.canManage)
    throw forbidden("Only the person who asked can change this request.")
}

/**
 * Sends a draft for approval. With no matching rule (or approvals off) it's
 * approved straight away.
 */
export async function submitRequest(
  ctx: PurchasingContext,
  id: string,
  opts: { canManage: boolean },
) {
  const result = await db.transaction(async (tx) => {
    const r = await lockRequest(tx, ctx.orgId, id)
    mayEdit(ctx, r, opts)
    if (r.status !== "draft") throw conflict("This request has already been sent.")
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, id))
    if (!n) throw conflict("Add at least one item first.")
    const approval = await submitForApproval(
      ctx,
      {
        docType: "purchase_requisition",
        docId: r.id,
        title: `${r.number} · ${r.title}`.slice(0, 200),
        link: `/purchasing/requests/${r.id}`,
        amountCents: r.estimatedTotalCents,
        currency: r.currency,
        departmentId: r.departmentId,
      },
      tx,
    )
    await tx
      .update(purchaseRequisition)
      .set({
        status: "submitted",
        submittedAt: new Date(),
        requestedBy: r.requestedBy ?? ctx.user.id,
      })
      .where(eq(purchaseRequisition.id, id))
    if (approval.status === "approved")
      await approve(tx, { ...r, status: "submitted" }, ctx.user.id)
    return approval
  })
  return result
}

async function approve(tx: Tx, r: PurchaseRequisition, actorId: string | null) {
  const [done] = await tx
    .update(purchaseRequisition)
    .set({ status: "approved", decidedAt: new Date() })
    .where(and(eq(purchaseRequisition.id, r.id), eq(purchaseRequisition.status, "submitted")))
    .returning()
  if (!done) return null
  await emit(tx, {
    orgId: r.orgId,
    type: "purchase_request.approved",
    payload: { requestId: r.id, totalCents: r.estimatedTotalCents, currency: r.currency },
    ref: { type: "purchase_requisition", id: r.id },
    actorId,
  })
  return done
}

/** Applies an approval outcome. Wired to `approval.decided`. Safe to run twice. */
export async function settleRequest(
  orgId: string,
  id: string,
  approved: boolean,
  actorId: string | null,
  requestId?: string,
) {
  return db.transaction(async (tx) => {
    const r = await lockRequest(tx, orgId, id).catch(() => null)
    if (!r || r.status !== "submitted") return null
    if (
      !(await matchesDecision(
        tx,
        orgId,
        {
          docType: "purchase_requisition",
          docId: r.id,
          amountCents: r.estimatedTotalCents,
          currency: r.currency,
        },
        { requestId, approved, actorId },
      ))
    )
      return null
    if (approved) return approve(tx, r, actorId)
    const [done] = await tx
      .update(purchaseRequisition)
      .set({ status: "rejected", decidedAt: new Date() })
      .where(eq(purchaseRequisition.id, id))
      .returning()
    return done ?? null
  })
}

/** Withdraws a request that hasn't been ordered. */
export async function cancelRequest(
  ctx: PurchasingContext,
  id: string,
  opts: { canManage: boolean },
) {
  await db.transaction(async (tx) => {
    const r = await lockRequest(tx, ctx.orgId, id)
    mayEdit(ctx, r, opts)
    if (!["draft", "submitted", "approved"].includes(r.status))
      throw conflict(`This request is ${r.status} and can't be cancelled.`)
    const [ordered] = await tx
      .select({ id: purchaseOrderLine.id })
      .from(purchaseOrderLine)
      .innerJoin(
        purchaseRequisitionLine,
        eq(purchaseRequisitionLine.id, purchaseOrderLine.requisitionLineId),
      )
      .where(eq(purchaseRequisitionLine.requisitionId, id))
      .limit(1)
    if (ordered)
      throw conflict("Some items are already on a purchase order. Cancel that order first.")
    await tx
      .update(purchaseRequisition)
      .set({ status: "cancelled" })
      .where(eq(purchaseRequisition.id, id))
    await cancelApproval(ctx.orgId, "purchase_requisition", id, tx)
  })
  await audit(ctx, "purchase_request.cancelled", "Cancelled a purchase request", {
    target: { type: "purchase_requisition", id },
  })
}

// ---------- Reading ----------

export async function listRequests(
  orgId: string,
  opts: {
    table?: TableParams
    status?: RequisitionStatus
    requestedBy?: string
    limit?: number
  } = {},
) {
  const pagination = tableWindow(
    opts.table,
    {
      number: purchaseRequisition.number,
      requester: user.name,
      estimate: purchaseRequisition.estimatedTotalCents,
      status: purchaseRequisition.status,
    },
    [purchaseRequisition.number, purchaseRequisition.title, user.name, hrDepartment.name],
    opts.limit,
  )
  return db
    .select({
      ...pagination.count,
      r: purchaseRequisition,
      requesterName: user.name,
      departmentName: hrDepartment.name,
      lines:
        sql<number>`(select count(*)::int from ${purchaseRequisitionLine} l where l.requisition_id = ${purchaseRequisition.id})`.mapWith(
          Number,
        ),
    })
    .from(purchaseRequisition)
    .leftJoin(user, eq(user.id, purchaseRequisition.requestedBy))
    .leftJoin(
      hrDepartment,
      and(
        eq(hrDepartment.id, purchaseRequisition.departmentId),
        eq(hrDepartment.orgId, purchaseRequisition.orgId),
      ),
    )
    .where(
      and(
        pagination.search,
        eq(purchaseRequisition.orgId, orgId),
        opts.status ? eq(purchaseRequisition.status, opts.status) : undefined,
        opts.requestedBy ? eq(purchaseRequisition.requestedBy, opts.requestedBy) : undefined,
      ),
    )
    .orderBy(...pagination.order(desc(purchaseRequisition.createdAt), desc(purchaseRequisition.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
}

/** A request with its lines, what's been ordered, its quotes, approval trail and what's needed next. */
export async function getRequest(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({ r: purchaseRequisition, requesterName: user.name, departmentName: hrDepartment.name })
    .from(purchaseRequisition)
    .leftJoin(user, eq(user.id, purchaseRequisition.requestedBy))
    .leftJoin(
      hrDepartment,
      and(
        eq(hrDepartment.id, purchaseRequisition.departmentId),
        eq(hrDepartment.orgId, purchaseRequisition.orgId),
      ),
    )
    .where(and(eq(purchaseRequisition.id, id), eq(purchaseRequisition.orgId, orgId)))
  if (!row) return null
  const [lines, quotes, quoteLines, ordered, approval, features] = await Promise.all([
    db
      .select({ l: purchaseRequisitionLine, sku: product.sku, supplierName: customer.name })
      .from(purchaseRequisitionLine)
      .leftJoin(product, eq(product.id, purchaseRequisitionLine.productId))
      .leftJoin(customer, eq(customer.id, purchaseRequisitionLine.supplierId))
      .where(eq(purchaseRequisitionLine.requisitionId, id))
      .orderBy(asc(purchaseRequisitionLine.position)),
    db
      .select({ q: supplierQuote, supplierName: customer.name })
      .from(supplierQuote)
      .innerJoin(customer, eq(customer.id, supplierQuote.supplierId))
      .where(and(eq(supplierQuote.requisitionId, id), eq(supplierQuote.orgId, orgId)))
      .orderBy(asc(supplierQuote.totalCents)),
    db
      .select({
        quoteId: supplierQuoteLine.quoteId,
        requestLineId: supplierQuoteLine.requisitionLineId,
        unitCostCents: supplierQuoteLine.unitCostCents,
      })
      .from(supplierQuoteLine)
      .innerJoin(supplierQuote, eq(supplierQuote.id, supplierQuoteLine.quoteId))
      .where(eq(supplierQuote.requisitionId, id)),
    db
      .select({
        requestLineId: purchaseOrderLine.requisitionLineId,
        orderId: purchaseOrder.id,
        orderNumber: purchaseOrder.number,
      })
      .from(purchaseOrderLine)
      .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
      .innerJoin(
        purchaseRequisitionLine,
        eq(purchaseRequisitionLine.id, purchaseOrderLine.requisitionLineId),
      )
      .where(eq(purchaseRequisitionLine.requisitionId, id)),
    approvalFor(orgId, "purchase_requisition", id),
    getFeatures(orgId),
  ])
  const needsQuotes = quotesNeeded(features.purchasing, row.r.estimatedTotalCents)
  return {
    ...row.r,
    requesterName: row.requesterName,
    departmentName: row.departmentName,
    lines: lines.map(({ l, sku, supplierName }) => ({
      ...l,
      sku,
      supplierName,
      order: ordered.find((o) => o.requestLineId === l.id) ?? null,
    })),
    quotes: quotes.map(({ q, supplierName }) => ({
      ...q,
      supplierName,
      prices: quoteLines.filter((x) => x.quoteId === q.id),
    })),
    approval,
    quotePolicy: {
      needed: needsQuotes,
      min: features.purchasing.quotesMin,
      chosen: quotes.find((q) => q.q.status === "chosen")?.q.id ?? null,
    },
  }
}

// ---------- Automatic requests from low stock ----------

/**
 * Adds a product at its reorder point to the business's automatic draft
 * request, unless it's already being requested or ordered. Wired to
 * `stock.low`; only for products that are bought, when the business has it
 * switched on. Safe to run twice.
 */
export async function requestLowStock(orgId: string, productId: string) {
  const f = await getFeatures(orgId)
  if (!f.modules.purchasing || !f.purchasing.autoRequestOnLowStock) return null
  if (!isUuid(productId)) return null
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(product)
      .where(and(eq(product.id, productId), eq(product.orgId, orgId)))
    if (!p || p.status !== "active" || p.replenishment !== "buy" || p.reorderPointMilli <= 0)
      return null
    const [onHand] = await tx
      .select({
        q: sql<number>`coalesce(sum(${stockLevel.quantityMilli}), 0)::bigint`.mapWith(Number),
      })
      .from(stockLevel)
      .where(eq(stockLevel.productId, p.id))
    const qty = onHand?.q ?? 0
    if (qty > p.reorderPointMilli) return null

    // Already asked for (open request) or on its way (open order)?
    const [requested] = await tx
      .select({ id: purchaseRequisitionLine.id })
      .from(purchaseRequisitionLine)
      .innerJoin(
        purchaseRequisition,
        eq(purchaseRequisition.id, purchaseRequisitionLine.requisitionId),
      )
      .where(
        and(
          eq(purchaseRequisitionLine.productId, p.id),
          inArray(purchaseRequisition.status, ["draft", "submitted", "approved"]),
        ),
      )
      .limit(1)
    if (requested) return null
    const [onOrder] = await tx
      .select({ id: purchaseOrderLine.id })
      .from(purchaseOrderLine)
      .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
      .where(
        and(
          eq(purchaseOrderLine.productId, p.id),
          notInArray(purchaseOrder.status, ["received", "closed", "cancelled"]),
          sql`${purchaseOrderLine.acceptedMilli} < ${purchaseOrderLine.quantityMilli}`,
        ),
      )
      .limit(1)
    if (onOrder) return null

    // The automatic draft (one per org; a unique index settles a race).
    const currency = f.business.currency
    let [draft] = await tx
      .select()
      .from(purchaseRequisition)
      .where(
        and(
          eq(purchaseRequisition.orgId, orgId),
          eq(purchaseRequisition.source, "low_stock"),
          eq(purchaseRequisition.status, "draft"),
        ),
      )
      .for("update")
    if (!draft) {
      try {
        ;[draft] = await tx
          .insert(purchaseRequisition)
          .values({
            orgId,
            number: await nextNumber(tx, orgId, "request"),
            source: "low_stock",
            title: "Restock low items",
            reason: "Added automatically as products reached their reorder point.",
            currency,
          })
          .returning()
      } catch (e) {
        if (pgCode(e) === "23505")
          throw new Error("automatic request created at the same time; retry")
        throw e
      }
    }
    if (!draft) return null
    const supplierId = p.preferredSupplierId
    const price = supplierId ? await listPrice(tx, orgId, supplierId, p.id) : null
    const est =
      price && price.currency === draft.currency
        ? price.unitCostCents
        : p.currency === draft.currency
          ? p.costCents
          : 0
    const quantityMilli = Math.max(
      suggestedOrder(qty, p.reorderPointMilli, p.reorderQtyMilli),
      price?.minQtyMilli ?? 0,
    )
    const [{ next } = { next: 0 }] = await tx
      .select({
        next: sql<number>`coalesce(max(${purchaseRequisitionLine.position}) + 1, 0)::int`.mapWith(
          Number,
        ),
      })
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, draft.id))
    await tx
      .insert(purchaseRequisitionLine)
      .values({
        orgId,
        requisitionId: draft.id,
        position: next,
        productId: p.id,
        description: p.name,
        unit: p.unit,
        quantityMilli,
        estUnitCostCents: est,
        supplierId,
      })
      .onConflictDoNothing()
    await tx
      .update(purchaseRequisition)
      .set({
        estimatedTotalCents: sql`(select coalesce(sum(round(l.quantity_milli * l.est_unit_cost_cents / 1000.0)), 0)::bigint from ${purchaseRequisitionLine} l where l.requisition_id = ${draft.id})`,
      })
      .where(eq(purchaseRequisition.id, draft.id))
    return draft
  })
}

/** Lines of approved requests not yet on an order, for the buyer's to-do list. */
export async function linesToOrder(orgId: string) {
  return db
    .select({
      requestId: purchaseRequisition.id,
      requestNumber: purchaseRequisition.number,
      lineId: purchaseRequisitionLine.id,
      description: purchaseRequisitionLine.description,
    })
    .from(purchaseRequisitionLine)
    .innerJoin(
      purchaseRequisition,
      eq(purchaseRequisition.id, purchaseRequisitionLine.requisitionId),
    )
    .leftJoin(
      purchaseOrderLine,
      eq(purchaseOrderLine.requisitionLineId, purchaseRequisitionLine.id),
    )
    .where(
      and(
        eq(purchaseRequisition.orgId, orgId),
        eq(purchaseRequisition.status, "approved"),
        sql`${purchaseOrderLine.id} is null`,
      ),
    )
}
