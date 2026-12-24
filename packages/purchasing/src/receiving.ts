import "server-only"

import { audit } from "@templates/audit"
import { db } from "@templates/db"
import {
  goodsReceipt,
  goodsReceiptLine,
  purchaseOrder,
  purchaseOrderLine,
  purchaseReturn,
  purchaseReturnLine,
} from "@templates/db/schema"
import { scopedAccess } from "@templates/db/scope"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { issueMany, receiveMany, sendLowStockAlerts, syncReorderTasks } from "@templates/inventory"
import { and, asc, eq, sql } from "drizzle-orm"

import {
  formatQuantity,
  lineTotal,
  outstanding,
  RECEIVABLE,
  type ReceiptInput,
  type ReturnInput,
  receiptInputSchema,
  returnInputSchema,
} from "./definitions"
import {
  conflict,
  forbidden,
  invalid,
  isUuid,
  nextNumber,
  notFound,
  ownLocation,
  type PurchasingContext,
  parse,
  pgCode,
  type Tx,
} from "./shared"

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

/**
 * Records goods arriving against an order, under a row lock on the order.
 *
 * - Accepted goods go into stock at the order's cost; rejected goods (with
 *   quality checks on) are recorded but never stocked, and stay outstanding.
 * - With partial receipts off, a delivery must bring everything still due.
 * - Accepting more than ordered is refused beyond the business's tolerance.
 * - The same idempotency key records one receipt, however often it's sent.
 */
export async function receiveGoods(
  ctx: PurchasingContext,
  purchaseOrderId: string,
  input: ReceiptInput,
) {
  const v = parse(receiptInputSchema, input)
  let products: string[] = []
  const result = await db.transaction(async (tx) => {
    // Lock first: a retry with the same key waits here, then finds the first receipt.
    const po = await lockOrder(tx, ctx.orgId, purchaseOrderId)
    if (!(await scopedAccess(ctx, "inventory.move", v.locationId, tx)).allowed)
      throw forbidden("This receiving location is outside your assignment.")
    if (v.idempotencyKey) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${ctx.orgId}),hashtext(${"goods-receipt:" + v.idempotencyKey}))`,
      )
      const [dup] = await tx
        .select()
        .from(goodsReceipt)
        .where(
          and(eq(goodsReceipt.orgId, ctx.orgId), eq(goodsReceipt.idempotencyKey, v.idempotencyKey)),
        )
      if (dup) {
        const stored = await tx
          .select()
          .from(goodsReceiptLine)
          .where(and(eq(goodsReceiptLine.orgId, ctx.orgId), eq(goodsReceiptLine.receiptId, dup.id)))
        const actual = v.lines.filter((l) => l.accepted > 0 || l.rejected > 0)
        const lines = new Map(actual.map((l) => [l.lineId, l]))
        if (
          dup.purchaseOrderId !== po.id ||
          dup.locationId !== v.locationId ||
          dup.receivedOn !== v.receivedOn ||
          dup.deliveryNote !== v.deliveryNote ||
          dup.note !== v.note ||
          stored.length !== actual.length ||
          stored.some((row) => {
            const input = lines.get(row.purchaseOrderLineId)
            return (
              !input ||
              input.accepted !== row.acceptedMilli ||
              input.rejected !== row.rejectedMilli ||
              input.rejectReason !== row.rejectReason
            )
          })
        )
          throw conflict(
            "This delivery was already submitted with different details. Refresh and check the receipts.",
          )
        return { receipt: dup, replay: true as const }
      }
    }
    if (!RECEIVABLE.includes(po.status))
      throw conflict(
        po.status === "draft" || po.status === "pending_approval"
          ? "Approve the order before receiving goods."
          : `This order is ${po.status.replace("_", " ")}.`,
      )
    const f = await getFeatures(ctx.orgId, tx)
    const loc = await ownLocation(tx, ctx.orgId, v.locationId)
    const lines = await tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, po.id))
      .orderBy(asc(purchaseOrderLine.position))
    const byId = new Map(lines.map((l) => [l.id, l]))
    const seen = new Set<string>()
    const incoming: {
      line: (typeof lines)[number]
      accepted: number
      rejected: number
      reason: string | null
    }[] = []
    for (const [i, x] of v.lines.entries()) {
      const line = byId.get(x.lineId)
      if (!line) throw invalid({ [`lines.${i}.lineId`]: "That item isn't on this order" })
      if (seen.has(x.lineId))
        throw invalid({ [`lines.${i}.lineId`]: "Each item once per delivery" })
      seen.add(x.lineId)
      if (x.accepted + x.rejected === 0) continue
      if (
        (x.expectedAcceptedMilli !== undefined && x.expectedAcceptedMilli !== line.acceptedMilli) ||
        (x.expectedRejectedMilli !== undefined && x.expectedRejectedMilli !== line.rejectedMilli)
      )
        throw conflict("Another delivery was recorded. Refresh and check the quantities still due.")
      if (!f.purchasing.receivingQc && x.rejected > 0)
        throw invalid({
          [`lines.${i}.rejected`]: "Quality checks are off: record only what you accept",
        })
      if (x.rejected > 0 && !x.rejectReason)
        throw invalid({ [`lines.${i}.rejectReason`]: "Say why it was rejected" })
      const limit = Math.floor((line.quantityMilli * (100 + f.purchasing.overReceiptPercent)) / 100)
      if (line.acceptedMilli + x.accepted > limit)
        throw invalid({
          [`lines.${i}.accepted`]:
            f.purchasing.overReceiptPercent > 0
              ? `At most ${formatQuantity(limit - line.acceptedMilli, line.unit)} more (${f.purchasing.overReceiptPercent}% over the order)`
              : `Only ${formatQuantity(outstanding(line), line.unit)} still due`,
        })
      incoming.push({ line, accepted: x.accepted, rejected: x.rejected, reason: x.rejectReason })
    }
    if (!incoming.length) throw invalid({ lines: "Enter what arrived" })
    if (!f.purchasing.partialReceipts) {
      const short = lines.find(
        (l) =>
          outstanding(l) > 0 &&
          (incoming.find((x) => x.line.id === l.id)?.accepted ?? 0) < outstanding(l),
      )
      if (short)
        throw conflict(
          `This business takes deliveries in full: ${short.description} needs ${formatQuantity(outstanding(short), short.unit)}.`,
        )
    }

    let receipt: typeof goodsReceipt.$inferSelect | undefined
    try {
      ;[receipt] = await tx
        .insert(goodsReceipt)
        .values({
          orgId: ctx.orgId,
          number: await nextNumber(tx, ctx.orgId, "receipt"),
          purchaseOrderId: po.id,
          locationId: loc.id,
          receivedOn: v.receivedOn,
          deliveryNote: v.deliveryNote,
          note: v.note,
          idempotencyKey: v.idempotencyKey ?? null,
          receivedBy: ctx.user.id,
        })
        .returning()
    } catch (e) {
      if (pgCode(e) === "23505" && v.idempotencyKey)
        throw conflict("This delivery was just recorded. Refresh.")
      throw e
    }
    if (!receipt) throw new Error("insert failed")
    await tx.insert(goodsReceiptLine).values(
      incoming.map((x) => ({
        orgId: ctx.orgId,
        receiptId: receipt.id,
        purchaseOrderLineId: x.line.id,
        productId: x.line.productId,
        acceptedMilli: x.accepted,
        rejectedMilli: x.rejected,
        rejectReason: x.reason,
        unitCostCents: x.line.unitCostCents,
      })),
    )
    for (const x of incoming)
      await tx
        .update(purchaseOrderLine)
        .set({
          acceptedMilli: sql`${purchaseOrderLine.acceptedMilli} + ${x.accepted}`,
          rejectedMilli: sql`${purchaseOrderLine.rejectedMilli} + ${x.rejected}`,
        })
        .where(eq(purchaseOrderLine.id, x.line.id))

    const stocked = incoming.filter((x) => x.line.productId && x.accepted > 0)
    if (stocked.length && !f.modules.inventory)
      throw conflict("Enable Inventory before receiving stock products.")
    if (stocked.length)
      await receiveMany(
        ctx,
        {
          locationId: loc.id,
          items: stocked.map((x) => ({
            productId: x.line.productId as string,
            quantityMilli: x.accepted,
            unitCostCents: x.line.unitCostCents,
            currency: po.currency,
          })),
          reference: `${po.number} / ${receipt.number}`,
          note: v.deliveryNote ? `Delivery note ${v.deliveryNote}` : null,
        },
        tx,
      )
    products = stocked.map((x) => x.line.productId as string)

    const after = lines.map((l) => {
      const x = incoming.find((i) => i.line.id === l.id)
      return { ...l, acceptedMilli: l.acceptedMilli + (x?.accepted ?? 0) }
    })
    const complete = after.every((l) => outstanding(l) === 0)
    await tx
      .update(purchaseOrder)
      .set({
        status: complete ? "received" : "partially_received",
        receivedAt: complete ? new Date() : null,
      })
      .where(eq(purchaseOrder.id, po.id))
    const acceptedCents = incoming.reduce(
      (n, x) => n + lineTotal(x.accepted, x.line.unitCostCents),
      0,
    )
    await emit(tx, {
      orgId: ctx.orgId,
      type: "goods.received",
      payload: {
        receiptId: receipt.id,
        purchaseOrderId: po.id,
        supplierId: po.supplierId,
        acceptedCents,
        currency: po.currency,
      },
      ref: { type: "goods_receipt", id: receipt.id },
      actorId: ctx.user.id,
    })
    return { receipt, replay: false as const, number: po.number }
  })
  if (!result.replay) {
    await syncReorderTasks(ctx, products)
    await audit(
      ctx,
      "goods.received",
      `Received ${result.receipt.number} against ${result.number}`,
      {
        target: { type: "purchase_order", id: purchaseOrderId },
      },
    )
  }
  return result
}

/**
 * Sends goods back to the supplier: goods rejected at receiving, and/or
 * accepted goods (taken back out of stock). Can't return more than arrived.
 */
export async function returnToSupplier(
  ctx: PurchasingContext,
  purchaseOrderId: string,
  input: ReturnInput,
) {
  const v = parse(returnInputSchema, input)
  let low: Awaited<ReturnType<typeof issueMany>>["low"] = []
  const ret = await db.transaction(async (tx) => {
    const po = await lockOrder(tx, ctx.orgId, purchaseOrderId)
    if (["draft", "pending_approval", "cancelled"].includes(po.status))
      throw conflict("Nothing has arrived on this order to return.")
    const lines = await tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, po.id))
    const byId = new Map(lines.map((l) => [l.id, l]))
    const seen = new Set<string>()
    const items: { line: (typeof lines)[number]; rejected: number; fromStock: number }[] = []
    for (const [i, x] of v.lines.entries()) {
      const line = byId.get(x.lineId)
      if (!line) throw invalid({ [`lines.${i}.lineId`]: "That item isn't on this order" })
      if (seen.has(x.lineId)) throw invalid({ lines: "List each item only once per return." })
      seen.add(x.lineId)
      const rejectedLeft = line.rejectedMilli - line.returnedRejectedMilli
      const stockLeft = line.acceptedMilli - line.returnedStockMilli
      if (x.rejected > rejectedLeft)
        throw invalid({
          [`lines.${i}.rejected`]: `Only ${formatQuantity(rejectedLeft, line.unit)} rejected and not yet returned`,
        })
      if (x.fromStock > stockLeft)
        throw invalid({
          [`lines.${i}.fromStock`]: `Only ${formatQuantity(stockLeft, line.unit)} received and not yet returned`,
        })
      if (x.rejected + x.fromStock > 0)
        items.push({ line, rejected: x.rejected, fromStock: x.fromStock })
    }
    if (!items.length) throw invalid({ lines: "Choose what goes back" })
    const fromStock = items.filter((x) => x.fromStock > 0 && x.line.productId)
    if (fromStock.length && !v.locationId)
      throw invalid({ locationId: "Choose where the stock leaves from" })
    if (v.locationId) {
      if (!(await scopedAccess(ctx, "inventory.move", v.locationId, tx)).allowed)
        throw forbidden("This return location is outside your assignment.")
      await ownLocation(tx, ctx.orgId, v.locationId)
    }
    if (fromStock.length && !(await getFeatures(ctx.orgId, tx)).modules.inventory)
      throw conflict("Enable Inventory before returning stock products.")

    const total = items.reduce(
      (n, x) => n + lineTotal(x.rejected + x.fromStock, x.line.unitCostCents),
      0,
    )
    const [r] = await tx
      .insert(purchaseReturn)
      .values({
        orgId: ctx.orgId,
        number: await nextNumber(tx, ctx.orgId, "return"),
        purchaseOrderId: po.id,
        supplierId: po.supplierId,
        locationId: v.locationId,
        reason: v.reason,
        currency: po.currency,
        totalCents: total,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!r) throw new Error("insert failed")
    const rows = items.flatMap((x) => [
      ...(x.rejected > 0
        ? [
            {
              orgId: ctx.orgId,
              returnId: r.id,
              purchaseOrderLineId: x.line.id,
              productId: x.line.productId,
              quantityMilli: x.rejected,
              fromStock: false,
              unitCostCents: x.line.unitCostCents,
            },
          ]
        : []),
      ...(x.fromStock > 0
        ? [
            {
              orgId: ctx.orgId,
              returnId: r.id,
              purchaseOrderLineId: x.line.id,
              productId: x.line.productId,
              quantityMilli: x.fromStock,
              fromStock: true,
              unitCostCents: x.line.unitCostCents,
            },
          ]
        : []),
    ])
    await tx.insert(purchaseReturnLine).values(rows)
    for (const x of items)
      await tx
        .update(purchaseOrderLine)
        .set({
          returnedRejectedMilli: sql`${purchaseOrderLine.returnedRejectedMilli} + ${x.rejected}`,
          returnedStockMilli: sql`${purchaseOrderLine.returnedStockMilli} + ${x.fromStock}`,
        })
        .where(eq(purchaseOrderLine.id, x.line.id))
    if (fromStock.length && v.locationId) {
      const issued = await issueMany(
        ctx,
        {
          locationId: v.locationId,
          items: fromStock.map((x) => ({
            productId: x.line.productId as string,
            quantityMilli: x.fromStock,
          })),
          reason: "returned",
          reference: `${po.number} / ${r.number}`,
          note: v.reason.slice(0, 500),
        },
        tx,
      )
      low = issued.low
    }
    await emit(tx, {
      orgId: ctx.orgId,
      type: "purchase.returned",
      payload: {
        returnId: r.id,
        purchaseOrderId: po.id,
        supplierId: po.supplierId,
        totalCents: total,
        currency: po.currency,
      },
      ref: { type: "purchase_return", id: r.id },
      actorId: ctx.user.id,
    })
    return { ...r, poNumber: po.number }
  })
  await sendLowStockAlerts(ctx, low)
  await audit(
    ctx,
    "purchase.returned",
    `Returned ${ret.number} against ${ret.poNumber}: ${ret.reason}`,
    {
      target: { type: "purchase_order", id: purchaseOrderId },
    },
  )
  return ret
}
