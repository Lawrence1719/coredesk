import "server-only"

import {
  cancelApproval,
  matchesDecision,
  type SubmitResult,
  submitForApproval,
} from "@templates/approvals"
import { db, type TableParams, tableWindow } from "@templates/db"
import { type Expense, expense, hrDepartment, user } from "@templates/db/schema"
import { emit } from "@templates/events"
import { recordMoney } from "@templates/ledger"
import { and, desc, eq } from "drizzle-orm"
import { z } from "zod"

import { type ExpenseStatus, expenseInputSchema, fieldErrors, formatMoney } from "./definitions"

export * from "./definitions"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type ExpensesContext = { orgId: string; user: { id: string; name?: string } }

export class ExpenseError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

const isUuid = (s: string) => z.uuid().safeParse(s).success
const notFound = () => new ExpenseError("Not found", 404)

/** Approved: mark it and post it to the money ledger as money out. Once only. */
async function post(tx: Tx, e: Expense, actorId: string | null) {
  const [done] = await tx
    .update(expense)
    .set({ status: "approved", postedAt: new Date() })
    .where(and(eq(expense.id, e.id), eq(expense.orgId, e.orgId), eq(expense.status, "submitted")))
    .returning()
  if (!done) return null
  await recordMoney(tx, {
    orgId: e.orgId,
    amountCents: -e.amountCents,
    currency: e.currency,
    source: "expense",
    refType: "expense",
    refId: e.id,
    memo: `${e.category}: ${e.description}`.slice(0, 200),
    createdBy: actorId,
  })
  await emit(tx, {
    orgId: e.orgId,
    type: "expense.approved",
    payload: { expenseId: e.id, amountCents: e.amountCents, currency: e.currency },
    ref: { type: "expense", id: e.id },
    actorId,
  })
  return done
}

/**
 * Records money spent. If an approval rule matches, it waits for approval;
 * otherwise (or with approvals off) it's approved and posted right away.
 */
export async function submitExpense(
  ctx: ExpensesContext,
  input: unknown,
): Promise<{ expense: Expense; approval: SubmitResult }> {
  const r = expenseInputSchema.safeParse(input)
  if (!r.success)
    throw new ExpenseError("Please fix the highlighted fields.", 400, fieldErrors(r.error))
  const data = r.data
  return db.transaction(async (tx) => {
    if (data.departmentId) {
      const [d] = await tx
        .select({ id: hrDepartment.id })
        .from(hrDepartment)
        .where(and(eq(hrDepartment.id, data.departmentId), eq(hrDepartment.orgId, ctx.orgId)))
      if (!d)
        throw new ExpenseError("Please fix the highlighted fields.", 400, {
          departmentId: "Unknown department",
        })
    }
    const [row] = await tx
      .insert(expense)
      .values({
        orgId: ctx.orgId,
        spentOn: data.spentOn,
        amountCents: data.amount,
        currency: data.currency,
        category: data.category,
        description: data.description,
        paidVia: data.paidVia,
        departmentId: data.departmentId,
        submittedBy: ctx.user.id,
      })
      .returning()
    if (!row) throw new Error("insert failed")
    const approval = await submitForApproval(
      ctx,
      {
        docType: "expense",
        docId: row.id,
        title: `${formatMoney(row.amountCents, row.currency)} · ${row.description}`.slice(0, 200),
        link: `/expenses/${row.id}`,
        amountCents: row.amountCents,
        currency: row.currency,
        departmentId: row.departmentId,
        category: row.category,
      },
      tx,
    )
    if (approval.status === "approved")
      return { expense: (await post(tx, row, ctx.user.id)) ?? row, approval }
    return { expense: row, approval }
  })
}

/**
 * Applies an approval outcome. Wired to `approval.decided` by the app.
 * Safe to run twice: only a waiting expense changes.
 */
export async function settleExpense(
  orgId: string,
  expenseId: string,
  approved: boolean,
  actorId: string | null,
  requestId?: string,
) {
  return db.transaction(async (tx) => {
    const [e] = await tx
      .select()
      .from(expense)
      .where(and(eq(expense.id, expenseId), eq(expense.orgId, orgId)))
      .for("update")
    if (!e || e.status !== "submitted") return null
    if (
      !(await matchesDecision(
        tx,
        orgId,
        {
          docType: "expense",
          docId: e.id,
          amountCents: e.amountCents,
          currency: e.currency,
        },
        { requestId, approved, actorId },
      ))
    )
      return null
    if (approved) return post(tx, e, actorId)
    const [done] = await tx
      .update(expense)
      .set({ status: "rejected" })
      .where(eq(expense.id, e.id))
      .returning()
    return done ?? null
  })
}

/** Withdraws a waiting expense. The person who submitted it, or a manager. */
export async function cancelExpense(
  ctx: ExpensesContext,
  id: string,
  opts: { canManage: boolean },
) {
  if (!isUuid(id)) throw notFound()
  return db.transaction(async (tx) => {
    const [e] = await tx
      .select()
      .from(expense)
      .where(and(eq(expense.id, id), eq(expense.orgId, ctx.orgId)))
      .for("update")
    if (!e) throw notFound()
    if (e.submittedBy !== ctx.user.id && !opts.canManage)
      throw new ExpenseError("Only the person who submitted it can withdraw it.", 403)
    if (e.status !== "submitted")
      throw new ExpenseError("Only a waiting expense can be withdrawn.", 409)
    await tx.update(expense).set({ status: "cancelled" }).where(eq(expense.id, e.id))
    await cancelApproval(ctx.orgId, "expense", e.id, tx)
  })
}

export async function listExpenses(
  orgId: string,
  opts: { table?: TableParams; status?: ExpenseStatus; submittedBy?: string; limit?: number } = {},
) {
  const pagination = tableWindow(
    opts.table,
    {
      date: expense.spentOn,
      what: expense.description,
      by: user.name,
      amount: expense.amountCents,
      status: expense.status,
    },
    [expense.businessRef, expense.description, expense.category, hrDepartment.name],
    opts.limit,
  )
  return db
    .select({
      ...pagination.count,
      expense,
      submittedByName: user.name,
      departmentName: hrDepartment.name,
    })
    .from(expense)
    .leftJoin(user, eq(user.id, expense.submittedBy))
    .leftJoin(
      hrDepartment,
      and(eq(hrDepartment.id, expense.departmentId), eq(hrDepartment.orgId, expense.orgId)),
    )
    .where(
      and(
        pagination.search,
        eq(expense.orgId, orgId),
        opts.status ? eq(expense.status, opts.status) : undefined,
        opts.submittedBy ? eq(expense.submittedBy, opts.submittedBy) : undefined,
      ),
    )
    .orderBy(...pagination.order(desc(expense.spentOn), desc(expense.createdAt), desc(expense.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
}

export async function getExpense(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({ expense, submittedByName: user.name, departmentName: hrDepartment.name })
    .from(expense)
    .leftJoin(user, eq(user.id, expense.submittedBy))
    .leftJoin(
      hrDepartment,
      and(eq(hrDepartment.id, expense.departmentId), eq(hrDepartment.orgId, expense.orgId)),
    )
    .where(and(eq(expense.id, id), eq(expense.orgId, orgId)))
  return row ?? null
}
