import "server-only"

import { audit } from "@templates/audit"
import { db, type TableParams, tableWindow } from "@templates/db"
import {
  customer,
  purchaseReturn,
  type SupplierBill,
  supplierBill,
  supplierCredit,
  supplierCreditApplication,
  supplierPayment,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { recordMoney } from "@templates/ledger"
import { and, asc, desc, eq, sql } from "drizzle-orm"

import {
  type CreditInput,
  creditInputSchema,
  due,
  formatMoney,
  PAYABLE,
  type PaymentInput,
  paymentInputSchema,
} from "./definitions"
import {
  conflict,
  invalid,
  isUuid,
  nextNumber,
  notFound,
  ownSupplier,
  type PayablesContext,
  parse,
  type Tx,
} from "./shared"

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

/** Status from what's been paid and credited. */
function statusFor(b: Pick<SupplierBill, "totalCents" | "paidCents" | "creditedCents">) {
  if (due(b) === 0) return "paid" as const
  return b.paidCents + b.creditedCents > 0 ? ("partially_paid" as const) : ("approved" as const)
}

async function afterChange(
  tx: Tx,
  before: SupplierBill,
  paidCents: number,
  creditedCents: number,
  actorId: string,
) {
  const status = statusFor({ totalCents: before.totalCents, paidCents, creditedCents })
  const [row] = await tx
    .update(supplierBill)
    .set({ paidCents, creditedCents, status, paidAt: status === "paid" ? new Date() : null })
    .where(eq(supplierBill.id, before.id))
    .returning()
  if (status === "paid" && before.status !== "paid")
    await emit(tx, {
      orgId: before.orgId,
      type: "bill.paid",
      payload: {
        billId: before.id,
        supplierId: before.supplierId,
        totalCents: before.totalCents,
        currency: before.currency,
      },
      ref: { type: "supplier_bill", id: before.id },
      actorId,
    })
  return row
}

/**
 * Pays (part of) an approved bill. Under a row lock, so racing payments
 * can never pay more than is owed. Posted to the money ledger as money out
 * in the same transaction. The same idempotency key records one payment.
 */
export async function payBill(ctx: PayablesContext, billId: string, input: PaymentInput) {
  const v = parse(paymentInputSchema, input)
  const result = await db.transaction(async (tx) => {
    const b = await lockBill(tx, ctx.orgId, billId)
    if (v.idempotencyKey) {
      // Different bills have different row locks but share the business key space.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${ctx.orgId}),hashtext(${"bill-payment:" + v.idempotencyKey}))`,
      )
      const [dup] = await tx
        .select()
        .from(supplierPayment)
        .where(
          and(
            eq(supplierPayment.orgId, ctx.orgId),
            eq(supplierPayment.idempotencyKey, v.idempotencyKey),
          ),
        )
      if (dup) {
        if (
          dup.billId !== b.id ||
          dup.amountCents !== v.amount ||
          dup.paidOn !== v.paidOn ||
          dup.method !== v.method ||
          dup.reference !== v.reference
        )
          throw conflict(
            "This payment was already submitted with different details. Refresh and check the payment history.",
          )
        return { payment: dup, bill: b, replay: true as const }
      }
    }
    if (!PAYABLE.includes(b.status))
      throw conflict(
        b.status === "paid" ? "This bill is already paid." : "Only an approved bill can be paid.",
      )
    const owed = due(b)
    if (v.expectedDueCents !== undefined && v.expectedDueCents !== owed)
      throw conflict(
        "The balance changed. Refresh and check payments and credits before recording another payment.",
      )
    if (v.amount > owed) throw invalid({ amount: `Only ${formatMoney(owed, b.currency)} is owed` })
    const [p] = await tx
      .insert(supplierPayment)
      .values({
        orgId: ctx.orgId,
        number: await nextNumber(tx, ctx.orgId, "payment"),
        billId: b.id,
        supplierId: b.supplierId,
        amountCents: v.amount,
        currency: b.currency,
        paidOn: v.paidOn,
        method: v.method,
        reference: v.reference,
        idempotencyKey: v.idempotencyKey ?? null,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!p) throw new Error("insert failed")
    await recordMoney(tx, {
      orgId: ctx.orgId,
      amountCents: -v.amount,
      currency: b.currency,
      source: "purchase",
      refType: "supplier_payment",
      refId: p.id,
      memo: `${b.number} · ${b.supplierRef}`,
      createdBy: ctx.user.id,
    })
    await emit(tx, {
      orgId: ctx.orgId,
      type: "supplier.paid",
      payload: {
        paymentId: p.id,
        billId: b.id,
        supplierId: b.supplierId,
        amountCents: v.amount,
        currency: b.currency,
      },
      ref: { type: "supplier_payment", id: p.id },
      actorId: ctx.user.id,
    })
    const bill = await afterChange(tx, b, b.paidCents + v.amount, b.creditedCents, ctx.user.id)
    return { payment: p, bill: bill ?? b, replay: false as const }
  })
  if (!result.replay)
    await audit(
      ctx,
      "supplier.paid",
      `Paid ${formatMoney(result.payment.amountCents, result.payment.currency)} on ${result.bill.number}`,
      { target: { type: "supplier_bill", id: billId } },
    )
  return result
}

/**
 * Removes a payment recorded by mistake. The ledger is append-only, so the
 * money is put back with a correcting entry.
 */
export async function deleteSupplierPayment(ctx: PayablesContext, paymentId: string) {
  if (!isUuid(paymentId)) throw notFound()
  const done = await db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(supplierPayment)
      .where(and(eq(supplierPayment.id, paymentId), eq(supplierPayment.orgId, ctx.orgId)))
    if (!p) throw notFound()
    const b = await lockBill(tx, ctx.orgId, p.billId)
    if (b.status === "void") throw conflict("This bill is void.")
    const [removed] = await tx
      .delete(supplierPayment)
      .where(eq(supplierPayment.id, p.id))
      .returning({ id: supplierPayment.id })
    if (!removed) throw conflict("That payment was already removed. Refresh the bill.")
    await recordMoney(tx, {
      orgId: ctx.orgId,
      amountCents: p.amountCents,
      currency: p.currency,
      source: "purchase",
      refType: "supplier_payment",
      refId: p.id,
      memo: `${b.number} payment removed`,
      createdBy: ctx.user.id,
    })
    await afterChange(tx, b, b.paidCents - p.amountCents, b.creditedCents, ctx.user.id)
    return { p, b }
  })
  await audit(
    ctx,
    "supplier.payment_deleted",
    `Removed a ${formatMoney(done.p.amountCents, done.p.currency)} payment from ${done.b.number}`,
    { target: { type: "supplier_bill", id: done.b.id } },
  )
}

// ---------- Credits ----------

/**
 * Records money a supplier owes back. From a return: one credit per return,
 * at most its value (defaults to it), and the return is marked credited.
 */
export async function createCredit(ctx: PayablesContext, input: CreditInput) {
  const v = parse(creditInputSchema, input)
  const credit = await db.transaction(async (tx) => {
    await ownSupplier(tx, ctx.orgId, v.supplierId)
    let amount = v.amount
    if (v.returnId) {
      const [r] = await tx
        .select()
        .from(purchaseReturn)
        .where(and(eq(purchaseReturn.id, v.returnId), eq(purchaseReturn.orgId, ctx.orgId)))
        .for("update")
      if (!r || r.supplierId !== v.supplierId)
        throw invalid({ returnId: "Choose a return to this supplier" })
      if (r.status === "credited")
        throw invalid({ returnId: "This return has already been credited" })
      if (r.currency !== v.currency) throw invalid({ currency: `The return is in ${r.currency}` })
      amount ??= r.totalCents
      if (amount > r.totalCents)
        throw invalid({ amount: `The return was worth ${formatMoney(r.totalCents, r.currency)}` })
      await tx.update(purchaseReturn).set({ status: "credited" }).where(eq(purchaseReturn.id, r.id))
    }
    if (!amount) throw invalid({ amount: "Enter the amount" })
    const [c] = await tx
      .insert(supplierCredit)
      .values({
        orgId: ctx.orgId,
        number: await nextNumber(tx, ctx.orgId, "credit"),
        supplierId: v.supplierId,
        returnId: v.returnId,
        supplierRef: v.supplierRef,
        amountCents: amount,
        currency: v.currency,
        reason: v.reason,
        creditedOn: v.creditedOn,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!c) throw new Error("insert failed")
    await emit(tx, {
      orgId: ctx.orgId,
      type: "supplier.credited",
      payload: {
        creditId: c.id,
        supplierId: c.supplierId,
        amountCents: c.amountCents,
        currency: c.currency,
      },
      ref: { type: "supplier_credit", id: c.id },
      actorId: ctx.user.id,
    })
    return c
  })
  await audit(
    ctx,
    "supplier.credited",
    `Recorded credit ${credit.number}: ${formatMoney(credit.amountCents, credit.currency)}`,
    {
      target: { type: "customer", id: credit.supplierId },
    },
  )
  return credit
}

async function creditLeft(tx: Tx, creditId: string) {
  const [r] = await tx
    .select({
      used: sql<number>`coalesce(sum(${supplierCreditApplication.amountCents}), 0)::bigint`.mapWith(
        Number,
      ),
    })
    .from(supplierCreditApplication)
    .where(eq(supplierCreditApplication.creditId, creditId))
  return r?.used ?? 0
}

/** Uses (part of) a credit against one of the same supplier's bills, reducing what's owed. */
export async function applyCredit(
  ctx: PayablesContext,
  creditId: string,
  billId: string,
  amountInput?: number | null,
) {
  if (!isUuid(creditId)) throw notFound()
  return db.transaction(async (tx) => {
    // Credit first, then bill: one fixed order so concurrent applications can't deadlock.
    const [c] = await tx
      .select()
      .from(supplierCredit)
      .where(and(eq(supplierCredit.id, creditId), eq(supplierCredit.orgId, ctx.orgId)))
      .for("update")
    if (!c) throw notFound()
    const b = await lockBill(tx, ctx.orgId, billId)
    if (b.supplierId !== c.supplierId)
      throw invalid({ billId: "That bill is from another supplier" })
    if (b.currency !== c.currency) throw invalid({ billId: `That bill is in ${b.currency}` })
    if (!PAYABLE.includes(b.status)) throw conflict("Credits go against approved, unpaid bills.")
    const left = c.amountCents - (await creditLeft(tx, c.id))
    const amount = amountInput ?? Math.min(left, due(b))
    if (!Number.isInteger(amount) || amount <= 0) throw invalid({ amount: "Nothing left to apply" })
    if (amount > left)
      throw invalid({ amount: `Only ${formatMoney(left, c.currency)} of this credit is left` })
    if (amount > due(b))
      throw invalid({ amount: `Only ${formatMoney(due(b), b.currency)} is owed` })
    await tx.insert(supplierCreditApplication).values({
      orgId: ctx.orgId,
      creditId: c.id,
      billId: b.id,
      amountCents: amount,
      createdBy: ctx.user.id,
    })
    return afterChange(tx, b, b.paidCents, b.creditedCents + amount, ctx.user.id)
  })
}

// ---------- Reading ----------

export async function listPayments(
  orgId: string,
  opts: { table?: TableParams; supplierId?: string; limit?: number } = {},
) {
  const pagination = tableWindow(
    opts.table,
    {
      paid: supplierPayment.paidOn,
      supplier: customer.name,
      bill: supplierBill.number,
      method: supplierPayment.method,
      amount: supplierPayment.amountCents,
    },
    [supplierPayment.reference, customer.name, supplierBill.number],
    opts.limit,
  )
  return db
    .select({
      ...pagination.count,
      p: supplierPayment,
      supplierName: customer.name,
      billNumber: supplierBill.number,
    })
    .from(supplierPayment)
    .innerJoin(customer, eq(customer.id, supplierPayment.supplierId))
    .innerJoin(supplierBill, eq(supplierBill.id, supplierPayment.billId))
    .where(
      and(
        pagination.search,
        eq(supplierPayment.orgId, orgId),
        opts.supplierId && isUuid(opts.supplierId)
          ? eq(supplierPayment.supplierId, opts.supplierId)
          : undefined,
      ),
    )
    .orderBy(
      ...pagination.order(
        desc(supplierPayment.paidOn),
        desc(supplierPayment.createdAt),
        desc(supplierPayment.id),
      ),
    )
    .limit(pagination.limit)
    .offset(pagination.offset)
}

/** Credits with what's left of each. */
export async function listCredits(
  orgId: string,
  opts: { supplierId?: string; open?: boolean } = {},
) {
  const rows = await db
    .select({
      c: supplierCredit,
      supplierName: customer.name,
      returnNumber: purchaseReturn.number,
      used: sql<number>`(select coalesce(sum(a.amount_cents), 0)::bigint from ${supplierCreditApplication} a where a.credit_id = ${supplierCredit.id})`.mapWith(
        Number,
      ),
    })
    .from(supplierCredit)
    .innerJoin(customer, eq(customer.id, supplierCredit.supplierId))
    .leftJoin(purchaseReturn, eq(purchaseReturn.id, supplierCredit.returnId))
    .where(
      and(
        eq(supplierCredit.orgId, orgId),
        opts.supplierId && isUuid(opts.supplierId)
          ? eq(supplierCredit.supplierId, opts.supplierId)
          : undefined,
      ),
    )
    .orderBy(asc(customer.name), desc(supplierCredit.creditedOn))
  return rows
    .map((r) => ({
      ...r.c,
      supplierName: r.supplierName,
      returnNumber: r.returnNumber,
      leftCents: r.c.amountCents - r.used,
    }))
    .filter((r) => !opts.open || r.leftCents > 0)
}

/** Returns to suppliers that haven't been credited yet. */
export async function uncreditedReturns(orgId: string) {
  return db
    .select({ r: purchaseReturn, supplierName: customer.name })
    .from(purchaseReturn)
    .innerJoin(customer, eq(customer.id, purchaseReturn.supplierId))
    .where(and(eq(purchaseReturn.orgId, orgId), eq(purchaseReturn.status, "sent")))
    .orderBy(desc(purchaseReturn.createdAt))
}
