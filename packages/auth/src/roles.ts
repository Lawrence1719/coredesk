import "server-only"

import { recordAudit } from "@templates/audit"
import { db } from "@templates/db"
import { invitation, member, organizationRole } from "@templates/db/schema"
import { APIError } from "better-auth/api"
import { and, eq } from "drizzle-orm"
import { headers } from "next/headers"

import {
  BUILT_IN_ROLES,
  covers,
  HIDDEN_RESOURCES,
  normalizeRoleName,
  PERMISSION_GROUPS,
  PRESET_ROLES,
  ROLE_NAME_PATTERN,
  roleLabel,
} from "./catalog"
import { requirePermission } from "./guards"
import { auth } from "./index"
import { type Permissions, type RoleName, roles } from "./permissions"
import { parseRoles, roleMemberCounts, rolePermissions, seedPresetRoles } from "./role-hooks"

export class RoleError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export type RoleSummary = {
  name: string
  label: string
  description: string
  builtIn: boolean
  permission: Permissions
  members: number
}

export type RoleInput = { name: string; description?: string | null; permission: Permissions }

const SHOWN = new Set(
  PERMISSION_GROUPS.flatMap((x) => x.items.map((i) => `${i.resource}:${i.action}`)),
)

/** Keeps only actions the roles screen shows, so a form can't smuggle in anything else. */
function clean(p: Permissions): Permissions {
  const out: Record<string, string[]> = {}
  for (const [resource, actions] of Object.entries(p ?? {})) {
    if ((HIDDEN_RESOURCES as readonly string[]).includes(resource)) continue
    const kept = [...new Set((actions ?? []).filter((a) => SHOWN.has(`${resource}:${a}`)))]
    if (kept.length) out[resource] = kept
  }
  return out as Permissions
}

function validate(input: RoleInput) {
  const name = normalizeRoleName(String(input.name ?? ""))
  const description = String(input.description ?? "").trim()
  const fieldErrors: Record<string, string> = {}
  if (!name) fieldErrors.name = "Give the role a name."
  else if (!ROLE_NAME_PATTERN.test(name))
    fieldErrors.name =
      "Use up to 40 letters, numbers, spaces or dashes, starting with a letter or number."
  else if (name in BUILT_IN_ROLES)
    fieldErrors.name = `"${roleLabel(name)}" is a built-in role. Pick another name.`
  if (description.length > 300)
    fieldErrors.description = "Keep the description under 300 characters."
  const permission = clean(input.permission)
  if (!Object.keys(permission).length)
    fieldErrors.permission = "Tick at least one thing this role can do."
  if (Object.keys(fieldErrors).length)
    throw new RoleError("Check the highlighted fields.", fieldErrors)
  return { name, description, permission }
}

/** Turns Better Auth's role errors into sentences people can act on. */
function friendly(e: unknown): never {
  if (e instanceof APIError) {
    const code = String((e.body as { code?: string } | undefined)?.code ?? "")
    if (code === "ROLE_NAME_IS_ALREADY_TAKEN")
      throw new RoleError("There's already a role with that name.", { name: "That name is taken." })
    if (code === "ROLE_IS_ASSIGNED_TO_MEMBERS")
      throw new RoleError("People still have this role. Give them another role first.")
    if (code === "TOO_MANY_ROLES")
      throw new RoleError("This business has reached the limit of 50 roles.")
    if (code === "ROLE_NOT_FOUND") throw new RoleError("That role no longer exists.")
    if (e.status === "FORBIDDEN")
      throw new RoleError("You can only give a role access you have yourself.")
  }
  throw e
}

/** Every role in the business: built-in ones first, then its own, with how many people hold each. */
export async function listRoles(orgId: string): Promise<RoleSummary[]> {
  const [saved, counts] = await Promise.all([
    db
      .select()
      .from(organizationRole)
      .where(eq(organizationRole.organizationId, orgId))
      .orderBy(organizationRole.createdAt, organizationRole.role),
    roleMemberCounts(orgId),
  ])
  const builtIn = (Object.keys(BUILT_IN_ROLES) as RoleName[]).map((name) => ({
    ...BUILT_IN_ROLES[name],
    builtIn: true,
    permission: clean(roles[name].statements as unknown as Permissions),
    members: counts[name] ?? 0,
  }))
  // Ready-made roles in their usual order, then the business's own in the order they were made.
  const rank = (name: string) => {
    const i = PRESET_ROLES.findIndex((p) => p.name === name)
    return i < 0 ? PRESET_ROLES.length : i
  }
  const sorted = [...saved].sort(
    (a, b) => rank(a.role) - rank(b.role) || a.createdAt.getTime() - b.createdAt.getTime(),
  )
  const custom = sorted.map((r) => ({
    name: r.role,
    label: roleLabel(r.role),
    description: r.description ?? "",
    builtIn: false,
    permission: clean(JSON.parse(r.permission) as Permissions),
    members: counts[r.role] ?? 0,
  }))
  return [...builtIn, ...custom]
}

export async function getRole(orgId: string, name: string) {
  return (await listRoles(orgId)).find((r) => r.name === name) ?? null
}

/** What the signed-in person can do, so screens only offer roles they're allowed to hand out. */
export async function myPermissions(orgId: string, userId: string) {
  const [me] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, userId)))
  if (!me) return { isOwner: false, permission: {} as Permissions }
  return {
    isOwner: parseRoles(me.role).includes("owner"),
    permission: await rolePermissions(orgId, me.role),
  }
}

/** Roles this person may give others: owners any, everyone else only roles within their own access. */
export async function grantableRoles(orgId: string, userId: string) {
  const [all, mine] = await Promise.all([listRoles(orgId), myPermissions(orgId, userId)])
  return all.filter(
    (r) => r.name !== "owner" && (mine.isOwner || covers(mine.permission, r.permission)),
  )
}

/** Editing or deleting a role needs access to everything it already grants, so nobody strips a role above them. */
async function assertCovers(orgId: string, userId: string, name: string) {
  const role = await getRole(orgId, name)
  if (!role || role.builtIn) throw new RoleError("Built-in roles can't be changed.")
  const mine = await myPermissions(orgId, userId)
  if (!mine.isOwner && !covers(mine.permission, role.permission))
    throw new RoleError("You can only change roles whose access you have yourself.")
  return role
}

export async function createRole(input: RoleInput) {
  const { orgId, user } = await requirePermission({ ac: ["create"] })
  const v = validate(input)
  await auth.api
    .createOrgRole({
      headers: await headers(),
      body: {
        role: v.name,
        permission: v.permission,
        additionalFields: { description: v.description },
      },
    })
    .catch(friendly)
  await recordAudit({
    orgId,
    actor: user,
    action: "role.created",
    target: { type: "role", id: v.name },
    summary: `Created the ${roleLabel(v.name)} role`,
    metadata: { permission: v.permission },
  })
  return { name: v.name }
}

export async function updateRole(currentName: string, input: RoleInput) {
  const { orgId, user } = await requirePermission({ ac: ["update"] })
  const before = await assertCovers(orgId, user.id, currentName)
  const v = validate(input)
  const renamed = v.name !== currentName
  await auth.api
    .updateOrgRole({
      headers: await headers(),
      body: {
        roleName: currentName,
        data: {
          permission: v.permission,
          description: v.description,
          ...(renamed ? { roleName: v.name } : {}),
        },
      },
    })
    .catch(friendly)

  // Better Auth renames the role but not the people holding it, so move them over too.
  if (renamed) await renameAssignments(orgId, currentName, v.name)

  await recordAudit({
    orgId,
    actor: user,
    action: "role.updated",
    target: { type: "role", id: v.name },
    summary: renamed
      ? `Renamed the ${roleLabel(currentName)} role to ${roleLabel(v.name)} and updated what it can do`
      : `Changed what the ${roleLabel(v.name)} role can do`,
    metadata: {
      from: before.permission,
      to: v.permission,
      ...(renamed ? { renamedFrom: currentName } : {}),
    },
  })
  return { name: v.name }
}

async function renameAssignments(orgId: string, from: string, to: string) {
  const swap = (role: string) =>
    parseRoles(role)
      .map((r) => (r === from ? to : r))
      .join(",")
  await db.transaction(async (tx) => {
    const members = await tx
      .select({ id: member.id, role: member.role })
      .from(member)
      .where(eq(member.organizationId, orgId))
    for (const m of members)
      if (parseRoles(m.role).includes(from))
        await tx
          .update(member)
          .set({ role: swap(m.role) })
          .where(eq(member.id, m.id))
    const invites = await tx
      .select({ id: invitation.id, role: invitation.role })
      .from(invitation)
      .where(and(eq(invitation.organizationId, orgId), eq(invitation.status, "pending")))
    for (const i of invites)
      if (i.role && parseRoles(i.role).includes(from))
        await tx
          .update(invitation)
          .set({ role: swap(i.role) })
          .where(eq(invitation.id, i.id))
  })
}

export async function deleteRole(name: string) {
  const { orgId, user } = await requirePermission({ ac: ["delete"] })
  await assertCovers(orgId, user.id, name)
  const pending = await db
    .select({ role: invitation.role })
    .from(invitation)
    .where(and(eq(invitation.organizationId, orgId), eq(invitation.status, "pending")))
  if (pending.some((i) => i.role && parseRoles(i.role).includes(name)))
    throw new RoleError("A pending invitation uses this role. Cancel it first.")
  await auth.api
    .deleteOrgRole({ headers: await headers(), body: { roleName: name } })
    .catch(friendly)
  await recordAudit({
    orgId,
    actor: user,
    action: "role.deleted",
    target: { type: "role", id: name },
    summary: `Deleted the ${roleLabel(name)} role`,
  })
}

/** Adds back any ready-made job roles the business deleted or never had (only ones the person could grant). */
export async function addPresetRoles() {
  const { orgId, user } = await requirePermission({ ac: ["create"] })
  const mine = await myPermissions(orgId, user.id)
  if (!mine.isOwner && !PRESET_ROLES.every((p) => covers(mine.permission, p.permission)))
    throw new RoleError(
      "Some ready-made roles have access you don't have. Ask an owner to add them.",
    )
  const added = await seedPresetRoles(orgId)
  if (added)
    await recordAudit({
      orgId,
      actor: user,
      action: "role.created",
      target: { type: "role", id: "presets" },
      summary: `Added ${added} ready-made role${added === 1 ? "" : "s"}`,
    })
  return { added }
}
