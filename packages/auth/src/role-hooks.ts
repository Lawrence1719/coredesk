import { db } from "@templates/db"
import { member, organizationRole } from "@templates/db/schema"
import { APIError } from "better-auth/api"
import type { OrganizationOptions } from "better-auth/plugins"
import { and, eq, inArray, sql } from "drizzle-orm"
import { headers } from "next/headers"

import type { GetSession } from "./audit-hooks"
import { covers, mergePermissions, PRESET_ROLES } from "./catalog"
import { type Permissions, roles } from "./permissions"

type Hooks = NonNullable<OrganizationOptions["organizationHooks"]>

/** "admin, cashier" -> ["admin", "cashier"] (Better Auth stores several roles comma-separated). */
export const parseRoles = (role: string) =>
  role
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean)

/** Everything a role (or comma-separated list of roles) can do in this org: code roles plus saved ones. */
export async function rolePermissions(orgId: string, role: string): Promise<Permissions> {
  const names = parseRoles(role)
  const fromCode = names.flatMap((n) => {
    const r = roles[n as keyof typeof roles]
    return r ? [r.statements as unknown as Permissions] : []
  })
  const saved = names.length
    ? await db
        .select({ permission: organizationRole.permission })
        .from(organizationRole)
        .where(
          and(eq(organizationRole.organizationId, orgId), inArray(organizationRole.role, names)),
        )
    : []
  return mergePermissions(...fromCode, ...saved.map((s) => JSON.parse(s.permission) as Permissions))
}

/** Adds the ready-made job roles a business doesn't have yet. Returns how many were added. */
export async function seedPresetRoles(orgId: string) {
  const added = await db
    .insert(organizationRole)
    .values(
      PRESET_ROLES.map((p) => ({
        organizationId: orgId,
        role: p.name,
        permission: JSON.stringify(p.permission),
        description: p.description,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: organizationRole.id })
  return added.length
}

/** How many people hold each role (a member with "admin,cashier" counts for both). */
export async function roleMemberCounts(orgId: string) {
  const rows = await db
    .select({ role: member.role, n: sql<number>`count(*)::int` })
    .from(member)
    .where(eq(member.organizationId, orgId))
    .groupBy(member.role)
  const out: Record<string, number> = {}
  for (const r of rows) for (const name of parseRoles(r.role)) out[name] = (out[name] ?? 0) + r.n
  return out
}

/**
 * Role rules on top of Better Auth's own checks:
 * - new businesses start with the ready-made job roles;
 * - nobody can give a role (by invite or role change) with access they don't have themselves,
 *   so a manager who can change roles can't make someone an accountant with "pay bills".
 */
export function roleHooks(getSession: GetSession): Hooks {
  async function assertCanGrant(orgId: string, role: string) {
    const s = await getSession(await headers()).catch(() => null)
    if (!s?.user) return // Server-side calls (seeding, scripts) aren't limited.
    const [me] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, orgId), eq(member.userId, s.user.id)))
    if (!me) return // Better Auth refuses non-members itself.
    if (parseRoles(me.role).includes("owner")) return
    const [mine, theirs] = await Promise.all([
      rolePermissions(orgId, me.role),
      rolePermissions(orgId, role),
    ])
    if (!covers(mine, theirs))
      throw new APIError("FORBIDDEN", {
        message: "You can only give people a role whose access you have yourself.",
      })
  }

  return {
    async afterCreateOrganization({ organization }) {
      await seedPresetRoles(organization.id)
    },
    async beforeUpdateMemberRole({ organization, newRole }) {
      await assertCanGrant(organization.id, newRole)
    },
    async beforeCreateInvitation({ invitation, organization }) {
      await assertCanGrant(organization.id, invitation.role)
    },
  }
}
