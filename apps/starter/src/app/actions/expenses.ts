"use server"

import { AuthError, can, requirePermission } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { cancelExpense, ExpenseError, type ExpenseInput, submitExpense } from "@templates/expenses"

import { flushEventsLater } from "@/lib/events"

export type ExpenseResult =
  | { ok: true; id?: string; status?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ id?: string; status?: string } | undefined | void>,
): Promise<ExpenseResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (e instanceof ExpenseError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission: Permissions) {
  const { user, orgId } = await requirePermission(permission)
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name } }
}

export async function submitExpenseAction(input: ExpenseInput) {
  return run(async () => {
    const r = await submitExpense(await ctxWith({ expense: ["submit"] }), input)
    return { id: r.expense.id, status: r.expense.status }
  })
}

export async function cancelExpenseAction(id: string) {
  return run(async () => {
    const ctx = await ctxWith({ expense: ["submit"] })
    await cancelExpense(ctx, id, { canManage: await can({ expense: ["manage"] }) })
  })
}
