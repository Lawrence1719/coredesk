import "server-only"

import { scopedAccess } from "@templates/db/scope"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { demoOrgId, eligibleVisitor } from "./demo"
import { demoEmail } from "./demo-policy"
import { auth } from "./index"
import type { Permissions } from "./permissions"

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message)
  }
}

/** Current session or null. Never trust anything from the client instead of this. */
export async function getSession() {
  const current = await auth.api.getSession({ headers: await headers() })
  if (
    current?.user.email === demoEmail &&
    (!demoOrgId ||
      current.session.activeOrganizationId !== demoOrgId ||
      (await eligibleVisitor())?.id !== current.user.id)
  )
    return null
  return current
}

/** For pages: signed-in user or redirect to sign-in. */
export async function requireUser() {
  const session = await getSession()
  if (!session) redirect("/sign-in")
  return session
}

/**
 * For pages: signed-in user with an active organization.
 * Returns `orgId` — every tenant query must filter by it.
 */
export async function requireOrg() {
  const session = await requireUser()
  const orgId = session.session.activeOrganizationId
  if (!orgId) redirect("/onboarding")
  return { ...session, orgId }
}

/** Throws 403 unless the user's role in the active org grants these permissions. */
export async function requirePermission(permissions: Permissions) {
  const ctx = await requireOrg()
  const scoped = await assignedPermission(ctx, permissions)
  if (scoped === false) throw new AuthError("Forbidden", 403)
  if (scoped === true) return ctx
  const { success } = await auth.api.hasPermission({
    headers: await headers(),
    body: { permissions },
  })
  if (!success) throw new AuthError("Forbidden", 403)
  return ctx
}

type OrgContext = Awaited<ReturnType<typeof requireOrg>>

/**
 * The one path to tenant data from server actions.
 * Checks session, active org and permission before the handler runs.
 *
 *   export const archiveCustomer = protectedAction(
 *     { permission: { customer: ["write"] } },
 *     async (ctx, id: string) => db.update(customers)...where(and(eq(customers.orgId, ctx.orgId), ...))
 *   )
 */
export function protectedAction<Args extends unknown[], R>(
  opts: { permission?: Permissions },
  handler: (ctx: OrgContext, ...args: Args) => Promise<R>,
) {
  return async (...args: Args): Promise<R> => {
    const ctx = opts.permission ? await requirePermission(opts.permission) : await requireOrg()
    return handler(ctx, ...args)
  }
}

/** True if the current user's role in the active org grants these permissions. */
export async function can(permissions: Permissions) {
  if (permissions.pos || permissions.inventory || permissions.approval) {
    const session = await getSession()
    const orgId = session?.session.activeOrganizationId
    if (!orgId || !session) return false
    const scoped = await assignedPermission({ orgId, user: session.user }, permissions)
    if (scoped !== null) return scoped
  }
  const { success } = await auth.api
    .hasPermission({ headers: await headers(), body: { permissions } })
    .catch(() => ({ success: false }))
  return success
}

// An opted-in member's operational rights replace broad account grants.
// This check controls discovery only. Writers check a concrete site as well.
async function assignedPermission(ctx: { orgId: string; user: { id: string } }, p: Permissions) {
  if (!p.pos && !p.inventory && !p.approval) return null
  const keys = Object.keys(p)
  const module = p.pos ? "pos" : p.inventory ? "inventory" : "approval"
  const actions = p[module] ?? []
  for (const action of actions) {
    const right = action === "refund" || action === "adjust" ? "request" : action
    const access = await scopedAccess(ctx, module + "." + right)
    if (!access.scoped) return null
    if (keys.length !== 1 || !access.allowed) return false
  }
  return actions.length > 0
}
