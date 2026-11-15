"use server"

import {
  ApprovalError,
  createRule,
  decide,
  deleteRule,
  type RuleInput,
  updateRule,
} from "@templates/approvals"
import { AuthError, requireOrg, requirePermission } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"

import { flushEventsLater } from "@/lib/events"

export type ApprovalResult =
  | { ok: true; id?: string; status?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ id?: string; status?: string } | undefined | void>,
): Promise<ApprovalResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (e instanceof ApprovalError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission?: Permissions) {
  const { user, orgId } = permission ? await requirePermission(permission) : await requireOrg()
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name } }
}

const manage = { approval: ["manage"] } satisfies Permissions

/** Anyone in the organization; the engine checks they're an approver for this step. */
export async function decideAction(requestId: string, approved: boolean, note: string) {
  return run(async () => {
    const r = await decide(await ctxWith(), requestId, { approved: approved === true, note })
    return { status: r.status }
  })
}

export async function createRuleAction(input: RuleInput) {
  return run(async () => ({ id: (await createRule(await ctxWith(manage), input)).id }))
}

export async function updateRuleAction(id: string, input: RuleInput) {
  return run(async () => {
    await updateRule(await ctxWith(manage), id, input)
  })
}

export async function deleteRuleAction(id: string) {
  return run(async () => {
    await deleteRule(await ctxWith(manage), id)
  })
}
