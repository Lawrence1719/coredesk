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
  product,
  purchaseOrder,
  purchaseOrderLine,
  type SupplierBill,
  supplierBill,
  supplierBillLine,
  supplierCredit,
  supplierCreditApplication,
  supplierPayment,
  user,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm"

import {
  addDays,
  type BillInput,
  type BillStatus,
  billInputSchema,
  formatMoney,
  lineTotal,
  type MatchOrderLine,
  matchBill,
} from "./definitions"
import {
  conflict,
  type Db,
  invalid,
  isUuid,
  nextNumber,
  notFound,
  ownSupplier,
  type PayablesContext,
  parse,
  pgCode,
  type Tx,
} from "./shared"

type Line = {
  purchaseOrderLineId: string | null
  productId: string | null
  description: string
  unit: string
  quantityMilli: number
  unitCostCents: number
}

/** Validates a bill and fills in lines from its purchase order. */
async function prepare(t: Db, orgId: string, input: BillInput) {
  const v = parse(billInputSchema, input)
  const supplier = await ownSupplier(t, orgId, v.supplierId)
  let po: typeof purchaseOrder.$inferSelect | null = null
  let orderLines: (typeof purchaseOrderLine.$inferSelect)[] = []
  if (v.purchaseOrderId) {
    const [row] = await t
      .select()
      .from(purchaseOrder)
      .where(and(eq(purchaseOrder.id, v.purchaseOrderId), eq(purchaseOrder.orgId, orgId)))
      .for("share")
    if (!row) throw invalid({ purchaseOrderId: "Choose an order from the list" })
    if (row.supplierId !== supplier.id)
      throw invalid({ purchaseOrderId: "That order is to another supplier" })
    if (["draft", "pending_approval", "cancelled"].includes(row.status))
      throw invalid({ purchaseOrderId: "Only approved orders can be billed" })
    if (row.currency !== v.currency) throw invalid({ currency: `The order is in ${row.currency}` })
    po = row
    orderLines = await t
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, row.id))
  }
  const lines: Line[] = []
  for (const [i, l] of v.lines.entries()) {
    if (l.purchaseOrderLineId) {
      const o = orderLines.find((x) => x.id === l.purchaseOrderLineId)
      if (!o) throw invalid({ [`lines.${i}.purchaseOrderLineId`]: "That item isn't on the order" })
      lines.push({
        purchaseOrderLineId: o.id,
        productId: o.productId,
        description: (l.description ?? o.description).slice(0, 300),
        unit: o.unit,
        quantityMilli: l.quantity,
        unitCostCents: l.unitCost,
      })
      continue
    }
    let description = l.description ?? ""
    let unit = "pcs"
    if (l.productId) {
      const [p] = await t
        .select()
        .from(product)
        .where(and(eq(product.id, l.productId), eq(product.orgId, orgId)))
      if (!p) throw invalid({ [`lines.${i}.productId`]: "Choose a product from the list" })
      description ||= p.name
      unit = p.unit
    }
    lines.push({
      purchaseOrderLineId: null,
      productId: l.productId,
      description: description.slice(0, 300),
      unit,
      quantityMilli: l.quantity,
      unitCostCents: l.unitCost,
    })
  }
  const subtotal = lines.reduce((n, l) => n + lineTotal(l.quantityMilli, l.unitCostCents), 0)
  const f = await getFeatures(orgId, t)
  const terms = po?.paymentTermsDays ?? supplier.paymentTermsDays ?? f.payables.defaultTermsDays
  const dueDate = v.dueDate ?? addDays(v.billDate, terms)
  if (dueDate < v.billDate) throw invalid({ dueDate: "Due on or after the bill date" })
  return { v, lines, subtotal, dueDate, po }
}

async function writeLines(tx: Tx, orgId: string, billId: string, lines: Line[]) {
  await tx
    .delete(supplierBillLine)
    .where(and(eq(supplierBillLine.billId, billId), eq(supplierBillLine.orgId, orgId)))
  if (lines.length)
    await tx.insert(supplierBillLine).values(
      lines.map((l, position) => ({
        orgId,
        billId,
        position,
        purchaseOrderLineId: l.purchaseOrderLineId,
        productId: l.productId,
        description: l.description,
        quantityMilli: l.quantityMilli,
        unitCostCents: l.unitCostCents,
        lineTotalCents: lineTotal(l.quantityMilli, l.unitCostCents),
      })),
    )
}

function duplicate(e: unknown) {
  return pgCode(e) === "23505"
    ? invalid({ supplierRef: "This supplier invoice number is already on another bill" })
    : null
}

/** Creation and optional submission are one intent: a blocked invoice must not reserve its reference. */
export async function createBill(
  ctx: PayablesContext,
  input: BillInput,
  options: { submit?: boolean } = {},
) {
  try {
    return await db.transaction(async (tx) => {
      const { v, lines, subtotal, dueDate } = await prepare(tx, ctx.orgId, input)
      const [b] = await tx
        .insert(supplierBill)
        .values({
          orgId: ctx.orgId,
          number: await nextNumber(tx, ctx.orgId, "bill"),
          supplierId: v.supplierId,
          supplierRef: v.supplierRef,
          purchaseOrderId: v.purchaseOrderId,
          billDate: v.billDate,
          dueDate,
          currency: v.currency,
          subtotalCents: subtotal,
          taxCents: v.tax,
          totalCents: subtotal + v.tax,
          notes: v.notes,
          createdBy: ctx.user.id,
        })
        .returning()
      if (!b) throw new Error("insert failed")
      await writeLines(tx, ctx.orgId, b.id, lines)
      return options.submit ? checkAndSubmit(tx, ctx, b) : b
    })
  } catch (e) {
    throw duplicate(e) ?? e
  }
}

async function lockBill(tx: Tx, orgId: string, id: string) {
  if (!isUuid(id)) throw notFound()
  const [b] = await tx
    .select()
    .from(supplierBill)
    .where(and(eq(supplierBill.id, id), eq(supplierBill.orgId, orgId)))
    .for("update")
  if (!b) throw notFound()
  return b
}

/** Draft and on-hold bills can be corrected. Fixing a held bill clears its hold. */
export async function updateBill(ctx: PayablesContext, id: string, input: BillInput) {
  try {
    await db.transaction(async (tx) => {
      const b = await lockBill(tx, ctx.orgId, id)
      if (!["draft", "on_hold"].includes(b.status))
        throw conflict("Only a draft or held bill can be changed.")
      const { v, lines, subtotal, dueDate } = await prepare(tx, ctx.orgId, input)
      await tx
        .update(supplierBill)
        .set({
          supplierId: v.supplierId,
          supplierRef: v.supplierRef,
          purchaseOrderId: v.purchaseOrderId,
          billDate: v.billDate,
          dueDate,
          currency: v.currency,
          subtotalCents: subtotal,
          taxCents: v.tax,
          totalCents: subtotal + v.tax,
          notes: v.notes,
          status: "draft",
          matchIssues: [],
          holdReleasedBy: null,
          holdReleasedAt: null,
          holdNote: null,
        })
        .where(eq(supplierBill.id, id))
      await writeLines(tx, ctx.orgId, id, lines)
    })
  } catch (e) {
    throw duplicate(e) ?? e
  }
}

/** Checks a bill against its order (and, three-way, what arrived), counting other live bills. */
async function check(tx: Tx, b: SupplierBill) {
  const f = await getFeatures(b.orgId, tx)
  const lines = await tx
    .select({
      description: supplierBillLine.description,
      purchaseOrderLineId: supplierBillLine.purchaseOrderLineId,
      quantityMilli: supplierBillLine.quantityMilli,
      unitCostCents: supplierBillLine.unitCostCents,
      unit: sql<string>`coalesce(${purchaseOrderLine.unit}, ${product.unit}, 'pcs')`,
    })
    .from(supplierBillLine)
    .leftJoin(purchaseOrderLine, eq(purchaseOrderLine.id, supplierBillLine.purchaseOrderLineId))
    .leftJoin(product, eq(product.id, supplierBillLine.productId))
    .where(eq(supplierBillLine.billId, b.id))
    .orderBy(asc(supplierBillLine.position))
  if (!lines.length) throw conflict("Add at least one line first.")
  const orderLines = new Map<string, MatchOrderLine>()
  const billedBefore = new Map<string, number>()
  if (b.purchaseOrderId) {
    const [order] = await tx
      .select({ status: purchaseOrder.status })
      .from(purchaseOrder)
      .where(and(eq(purchaseOrder.id, b.purchaseOrderId), eq(purchaseOrder.orgId, b.orgId)))
      .for("share")
    if (!order || ["draft", "pending_approval", "cancelled"].includes(order.status))
      throw conflict("This purchase order is no longer available for billing.")
    // Lock the order's lines so two bills checked at once can't both use the same goods.
    const rows = await tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, b.purchaseOrderId))
      .for("update")
    for (const r of rows) orderLines.set(r.id, r)
    const others = await tx
      .select({
        lineId: supplierBillLine.purchaseOrderLineId,
        q: sql<number>`sum(${supplierBillLine.quantityMilli})::bigint`.mapWith(Number),
      })
      .from(supplierBillLine)
      .innerJoin(supplierBill, eq(supplierBill.id, supplierBillLine.billId))
      .where(
        and(
          inArray(
            supplierBillLine.purchaseOrderLineId,
            rows.map((r) => r.id),
          ),
          ne(supplierBill.id, b.id),
          inArray(supplierBill.status, [
            "pending_approval",
            "approved",
            "partially_paid",
            "paid",
            "on_hold",
          ]),
        ),
      )
      .groupBy(supplierBillLine.purchaseOrderLineId)
    for (const o of others) if (o.lineId) billedBefore.set(o.lineId, o.q)
  }
  return {
    issues: matchBill(lines, orderLines, billedBefore, f.payables, !!b.purchaseOrderId),
    onMismatch: f.payables.onMismatch,
  }
}

async function toApproval(tx: Tx, ctx: PayablesContext, b: SupplierBill) {
  const [supplier] = await tx
    .select({ name: customer.name })
    .from(customer)
    .where(eq(customer.id, b.supplierId))
  const approval = await submitForApproval(
    ctx,
    {
      docType: "supplier_bill",
      docId: b.id,
      title: `${b.number} · ${supplier?.name ?? "Supplier"} · ${b.supplierRef}`.slice(0, 200),
      link: `/payables/bills/${b.id}`,
      amountCents: b.totalCents,
      currency: b.currency,
    },
    tx,
  )
  if (approval.status === "approved")
    return approve(tx, { ...b, status: "pending_approval" }, ctx.user.id)
  const [row] = await tx
    .update(supplierBill)
    .set({ status: "pending_approval" })
    .where(eq(supplierBill.id, b.id))
    .returning()
  return row
}

async function approve(tx: Tx, b: SupplierBill, actorId: string | null) {
  const [done] = await tx
    .update(supplierBill)
    .set({ status: "approved", approvedAt: new Date() })
    .where(
      and(
        eq(supplierBill.id, b.id),
        inArray(supplierBill.status, ["draft", "on_hold", "pending_approval"]),
      ),
    )
    .returning()
  if (!done) return null
  await emit(tx, {
    orgId: b.orgId,
    type: "bill.approved",
    payload: {
      billId: b.id,
      supplierId: b.supplierId,
      totalCents: b.totalCents,
      currency: b.currency,
      dueDate: b.dueDate,
    },
    ref: { type: "supplier_bill", id: b.id },
    actorId,
  })
  return done
}

/**
 * Sends a bill on: checks it against the order first. Differences either
 * refuse it or hold it for someone to release, as the business chooses.
 * A matching bill goes to approval (approved at once with no rule).
 */
export async function submitBill(ctx: PayablesContext, id: string) {
  return db.transaction(async (tx) => checkAndSubmit(tx, ctx, await lockBill(tx, ctx.orgId, id)))
}

async function checkAndSubmit(tx: Tx, ctx: PayablesContext, b: SupplierBill) {
  const id = b.id
  if (!["draft", "on_hold"].includes(b.status))
    throw conflict("This bill has already been sent on.")
  const { issues, onMismatch } = await check(tx, b)
  if (issues.length && !b.holdReleasedAt) {
    if (onMismatch === "block") throw conflict(`This bill doesn't match: ${issues.join(" ")}`)
    const [row] = await tx
      .update(supplierBill)
      .set({ status: "on_hold", matchIssues: issues })
      .where(eq(supplierBill.id, id))
      .returning()
    return row ?? b
  }
  await tx.update(supplierBill).set({ matchIssues: issues }).where(eq(supplierBill.id, id))
  return (await toApproval(tx, ctx, { ...b, matchIssues: issues })) ?? b
}

/** Accepts a held bill's differences (with a reason) and sends it to approval. */
export async function releaseHold(ctx: PayablesContext, id: string, note: string) {
  const why = note.trim().slice(0, 500)
  if (!why) throw invalid({ note: "Say why it's fine" })
  const b = await db.transaction(async (tx) => {
    const b = await lockBill(tx, ctx.orgId, id)
    if (b.status !== "on_hold") throw conflict("This bill isn't on hold.")
    const { issues, onMismatch } = await check(tx, b)
    if (onMismatch === "block" && issues.length)
      throw conflict("The business now blocks mismatches. Correct this bill and check it again.")
    if (!issues.length || JSON.stringify(issues) !== JSON.stringify(b.matchIssues))
      throw conflict("The match changed. Check the bill again before releasing it.")
    const [held] = await tx
      .update(supplierBill)
      .set({ holdReleasedBy: ctx.user.id, holdReleasedAt: new Date(), holdNote: why })
      .where(eq(supplierBill.id, id))
      .returning()
    if (!held) throw notFound()
    await toApproval(tx, ctx, held)
    return held
  })
  await audit(
    ctx,
    "bill.hold_released",
    `Released ${b.number} despite: ${b.matchIssues.join(" ")} Reason: ${why}`,
    {
      target: { type: "supplier_bill", id },
    },
  )
}

/** Approval outcome. A rejected bill goes back to draft. Safe to run twice. */
export async function settleBill(
  orgId: string,
  id: string,
  approved: boolean,
  actorId: string | null,
  requestId?: string,
) {
  return db.transaction(async (tx) => {
    const b = await lockBill(tx, orgId, id).catch(() => null)
    if (!b || b.status !== "pending_approval") return null
    if (
      !(await matchesDecision(
        tx,
        orgId,
        {
          docType: "supplier_bill",
          docId: b.id,
          amountCents: b.totalCents,
          currency: b.currency,
        },
        { requestId, approved, actorId },
      ))
    )
      return null
    if (approved) return approve(tx, b, actorId)
    const [row] = await tx
      .update(supplierBill)
      .set({ status: "draft", holdReleasedAt: null, holdReleasedBy: null, holdNote: null })
      .where(eq(supplierBill.id, id))
      .returning()
    return row ?? null
  })
}

/** Voids a bill nothing has been paid or credited against. */
export async function voidBill(ctx: PayablesContext, id: string, reason: string) {
  const why = reason.trim().slice(0, 500)
  if (!why) throw invalid({ reason: "Say why" })
  const b = await db.transaction(async (tx) => {
    const b = await lockBill(tx, ctx.orgId, id)
    if (b.status === "void") throw conflict("This bill is already void.")
    if (b.paidCents > 0 || b.creditedCents > 0)
      throw conflict("Payments or credits are on this bill. Remove the payments first.")
    await tx
      .update(supplierBill)
      .set({ status: "void", voidReason: why })
      .where(eq(supplierBill.id, id))
    await cancelApproval(ctx.orgId, "supplier_bill", id, tx)
    return b
  })
  await audit(
    ctx,
    "bill.voided",
    `Voided ${b.number} (${formatMoney(b.totalCents, b.currency)}): ${why}`,
    {
      target: { type: "supplier_bill", id },
    },
  )
}

export async function deleteBill(ctx: PayablesContext, id: string) {
  await db.transaction(async (tx) => {
    const b = await lockBill(tx, ctx.orgId, id)
    if (b.status !== "draft") throw conflict("Only a draft bill can be deleted. Void it instead.")
    await tx.delete(supplierBill).where(eq(supplierBill.id, id))
  })
}

// ---------- Reading ----------

export async function listBills(
  orgId: string,
  opts: {
    table?: TableParams
    status?: BillStatus | BillStatus[]
    supplierId?: string
    purchaseOrderId?: string
    limit?: number
  } = {},
) {
  const pagination = tableWindow(
    opts.table,
    {
      number: supplierBill.number,
      supplier: customer.name,
      due: supplierBill.dueDate,
      total: supplierBill.totalCents,
      status: supplierBill.status,
    },
    [supplierBill.number, supplierBill.supplierRef, customer.name, purchaseOrder.number],
    opts.limit,
  )
  const statuses = opts.status ? (Array.isArray(opts.status) ? opts.status : [opts.status]) : null
  return db
    .select({
      ...pagination.count,
      b: supplierBill,
      supplierName: customer.name,
      orderNumber: purchaseOrder.number,
    })
    .from(supplierBill)
    .innerJoin(customer, eq(customer.id, supplierBill.supplierId))
    .leftJoin(purchaseOrder, eq(purchaseOrder.id, supplierBill.purchaseOrderId))
    .where(
      and(
        pagination.search,
        eq(supplierBill.orgId, orgId),
        statuses ? inArray(supplierBill.status, statuses) : undefined,
        opts.supplierId && isUuid(opts.supplierId)
          ? eq(supplierBill.supplierId, opts.supplierId)
          : undefined,
        opts.purchaseOrderId && isUuid(opts.purchaseOrderId)
          ? eq(supplierBill.purchaseOrderId, opts.purchaseOrderId)
          : undefined,
      ),
    )
    .orderBy(
      ...pagination.order(
        desc(supplierBill.billDate),
        desc(supplierBill.createdAt),
        desc(supplierBill.id),
      ),
    )
    .limit(pagination.limit)
    .offset(pagination.offset)
}

export async function getBill(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({
      b: supplierBill,
      supplierName: customer.name,
      orderNumber: purchaseOrder.number,
      releasedByName: user.name,
    })
    .from(supplierBill)
    .innerJoin(customer, eq(customer.id, supplierBill.supplierId))
    .leftJoin(purchaseOrder, eq(purchaseOrder.id, supplierBill.purchaseOrderId))
    .leftJoin(user, eq(user.id, supplierBill.holdReleasedBy))
    .where(and(eq(supplierBill.id, id), eq(supplierBill.orgId, orgId)))
  if (!row) return null
  const [lines, payments, credits, approval] = await Promise.all([
    db
      .select({
        l: supplierBillLine,
        orderedMilli: purchaseOrderLine.quantityMilli,
        orderCost: purchaseOrderLine.unitCostCents,
        unit: purchaseOrderLine.unit,
      })
      .from(supplierBillLine)
      .leftJoin(purchaseOrderLine, eq(purchaseOrderLine.id, supplierBillLine.purchaseOrderLineId))
      .where(eq(supplierBillLine.billId, id))
      .orderBy(asc(supplierBillLine.position)),
    db
      .select({ p: supplierPayment, byName: user.name })
      .from(supplierPayment)
      .leftJoin(user, eq(user.id, supplierPayment.createdBy))
      .where(and(eq(supplierPayment.billId, id), eq(supplierPayment.orgId, orgId)))
      .orderBy(asc(supplierPayment.createdAt)),
    db
      .select({
        id: supplierCreditApplication.id,
        amountCents: supplierCreditApplication.amountCents,
        createdAt: supplierCreditApplication.createdAt,
        creditNumber: supplierCredit.number,
        reason: supplierCredit.reason,
      })
      .from(supplierCreditApplication)
      .innerJoin(supplierCredit, eq(supplierCredit.id, supplierCreditApplication.creditId))
      .where(eq(supplierCreditApplication.billId, id)),
    approvalFor(orgId, "supplier_bill", id),
  ])
  return {
    ...row.b,
    supplierName: row.supplierName,
    orderNumber: row.orderNumber,
    releasedByName: row.releasedByName,
    lines: lines.map(({ l, orderedMilli, orderCost, unit }) => ({
      ...l,
      orderedMilli,
      orderCost,
      unit: unit ?? "pcs",
    })),
    payments: payments.map(({ p, byName }) => ({ ...p, byName })),
    credits,
    approval,
  }
}

/**
 * Lines for a new bill against an order: what's billable and not yet billed
 * (received, for three-way matching; ordered otherwise), at the order's prices.
 */
export async function billFromOrder(orgId: string, purchaseOrderId: string) {
  if (!isUuid(purchaseOrderId)) return null
  const [po] = await db
    .select({ po: purchaseOrder, supplierName: customer.name })
    .from(purchaseOrder)
    .innerJoin(customer, eq(customer.id, purchaseOrder.supplierId))
    .where(and(eq(purchaseOrder.id, purchaseOrderId), eq(purchaseOrder.orgId, orgId)))
  if (!po || ["draft", "pending_approval", "cancelled"].includes(po.po.status)) return null
  const f = await getFeatures(orgId)
  const lines = await db
    .select()
    .from(purchaseOrderLine)
    .where(eq(purchaseOrderLine.purchaseOrderId, purchaseOrderId))
    .orderBy(asc(purchaseOrderLine.position))
  const billed = await db
    .select({
      lineId: supplierBillLine.purchaseOrderLineId,
      q: sql<number>`sum(${supplierBillLine.quantityMilli})::bigint`.mapWith(Number),
    })
    .from(supplierBillLine)
    .innerJoin(supplierBill, eq(supplierBill.id, supplierBillLine.billId))
    .where(and(eq(supplierBill.purchaseOrderId, purchaseOrderId), ne(supplierBill.status, "void")))
    .groupBy(supplierBillLine.purchaseOrderLineId)
  const billedBy = new Map(billed.map((b) => [b.lineId, b.q]))
  return {
    order: po.po,
    supplierName: po.supplierName,
    lines: lines
      .map((l) => {
        const billable =
          f.payables.matching === "three_way"
            ? l.acceptedMilli - l.returnedStockMilli
            : l.quantityMilli
        return {
          purchaseOrderLineId: l.id,
          productId: l.productId,
          description: l.description,
          unit: l.unit,
          quantityMilli: Math.max(0, billable - (billedBy.get(l.id) ?? 0)),
          unitCostCents: l.unitCostCents,
        }
      })
      .filter((l) => l.quantityMilli > 0),
  }
}
