import "server-only"

import { db } from "@templates/db"
import {
  purchaseOrderLine,
  purchaseRequisition,
  purchaseRequisitionLine,
  supplierQuote,
  supplierQuoteLine,
} from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import { and, eq, inArray, ne, sql } from "drizzle-orm"

import { lineTotal, type QuoteInput, quoteInputSchema, quotesNeeded } from "./definitions"
import {
  conflict,
  invalid,
  isUuid,
  notFound,
  ownSupplier,
  type PurchasingContext,
  parse,
  pgCode,
  type Tx,
} from "./shared"

async function lockApproved(tx: Tx, orgId: string, requestId: string) {
  if (!isUuid(requestId)) throw notFound()
  const [r] = await tx
    .select()
    .from(purchaseRequisition)
    .where(and(eq(purchaseRequisition.id, requestId), eq(purchaseRequisition.orgId, orgId)))
    .for("update")
  if (!r) throw notFound()
  if (r.status !== "approved")
    throw conflict("Quotes are collected once a request is approved, before ordering.")
  return r
}

async function anyOrdered(tx: Tx, requestId: string) {
  const [o] = await tx
    .select({ id: purchaseOrderLine.id })
    .from(purchaseOrderLine)
    .innerJoin(
      purchaseRequisitionLine,
      eq(purchaseRequisitionLine.id, purchaseOrderLine.requisitionLineId),
    )
    .where(eq(purchaseRequisitionLine.requisitionId, requestId))
    .limit(1)
  return !!o
}

/**
 * Records a supplier's quote for every item on an approved request. One
 * quote per supplier per request; sending it again replaces it (unless it
 * was chosen).
 */
export async function addQuote(ctx: PurchasingContext, requestId: string, input: QuoteInput) {
  const v = parse(quoteInputSchema, input)
  return db.transaction(async (tx) => {
    const r = await lockApproved(tx, ctx.orgId, requestId)
    if (await anyOrdered(tx, requestId)) throw conflict("This request has already been ordered.")
    await ownSupplier(tx, ctx.orgId, v.supplierId)
    const lines = await tx
      .select()
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, requestId))
    const price = new Map(v.prices.map((p) => [p.requestLineId, p.unitCost]))
    for (const id of price.keys())
      if (!lines.some((l) => l.id === id))
        throw invalid({ prices: "Price only items on this request" })
    const missing = lines.findIndex((l) => !price.has(l.id))
    if (missing >= 0) throw invalid({ [`prices.${missing}.unitCost`]: "Price every item" })
    const total = lines.reduce((n, l) => n + lineTotal(l.quantityMilli, price.get(l.id) ?? 0), 0)

    const [existing] = await tx
      .select()
      .from(supplierQuote)
      .where(
        and(eq(supplierQuote.requisitionId, requestId), eq(supplierQuote.supplierId, v.supplierId)),
      )
    if (existing?.status === "chosen")
      throw conflict("That supplier's quote was chosen. Choose another first to change it.")
    if (existing) await tx.delete(supplierQuote).where(eq(supplierQuote.id, existing.id))
    try {
      const [q] = await tx
        .insert(supplierQuote)
        .values({
          orgId: ctx.orgId,
          requisitionId: requestId,
          supplierId: v.supplierId,
          reference: v.reference,
          validUntil: v.validUntil,
          leadTimeDays: v.leadTimeDays,
          currency: r.currency,
          totalCents: total,
          notes: v.notes,
          createdBy: ctx.user.id,
        })
        .returning()
      if (!q) throw new Error("insert failed")
      await tx.insert(supplierQuoteLine).values(
        lines.map((l) => ({
          orgId: ctx.orgId,
          quoteId: q.id,
          requisitionLineId: l.id,
          unitCostCents: price.get(l.id) ?? 0,
        })),
      )
      return q
    } catch (e) {
      if (pgCode(e) === "23505")
        throw conflict("Someone just added this supplier's quote. Refresh.")
      throw e
    }
  })
}

/**
 * Picks the winning quote. When the business asks for quotes, there must be
 * enough of them first. The others are marked declined.
 */
export async function chooseQuote(ctx: PurchasingContext, quoteId: string) {
  if (!isUuid(quoteId)) throw notFound()
  return db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(supplierQuote)
      .where(and(eq(supplierQuote.id, quoteId), eq(supplierQuote.orgId, ctx.orgId)))
    if (!q) throw notFound()
    const r = await lockApproved(tx, ctx.orgId, q.requisitionId)
    if (await anyOrdered(tx, r.id)) throw conflict("This request has already been ordered.")
    const f = await getFeatures(ctx.orgId, tx)
    if (quotesNeeded(f.purchasing, r.estimatedTotalCents)) {
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
        .from(supplierQuote)
        .where(eq(supplierQuote.requisitionId, r.id))
      if (n < f.purchasing.quotesMin)
        throw conflict(
          `Get at least ${f.purchasing.quotesMin} quotes before choosing (${n} so far).`,
        )
    }
    await tx
      .update(supplierQuote)
      .set({ status: "declined" })
      .where(and(eq(supplierQuote.requisitionId, r.id), ne(supplierQuote.id, quoteId)))
    await tx.update(supplierQuote).set({ status: "chosen" }).where(eq(supplierQuote.id, quoteId))
  })
}

export async function deleteQuote(ctx: PurchasingContext, quoteId: string) {
  if (!isUuid(quoteId)) throw notFound()
  await db.transaction(async (tx) => {
    const [q] = await tx
      .select()
      .from(supplierQuote)
      .where(and(eq(supplierQuote.id, quoteId), eq(supplierQuote.orgId, ctx.orgId)))
    if (!q) throw notFound()
    await lockApproved(tx, ctx.orgId, q.requisitionId)
    if (await anyOrdered(tx, q.requisitionId))
      throw conflict("This request has already been ordered.")
    await tx.delete(supplierQuote).where(eq(supplierQuote.id, quoteId))
    if (q.status === "chosen")
      await tx
        .update(supplierQuote)
        .set({ status: "received" })
        .where(
          and(
            eq(supplierQuote.requisitionId, q.requisitionId),
            inArray(supplierQuote.status, ["declined"]),
          ),
        )
  })
}
