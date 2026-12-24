import "server-only"
import { db } from "@templates/db"
import { auditLog } from "@templates/db/schema"
import { getFeatures, isOrgOwner } from "@templates/features"
import { sql } from "drizzle-orm"
import { z } from "zod"
import { type Assignment, RIGHTS, validRights } from "./retail-rights"

type Actor = { orgId: string; user: { id: string; name: string; email: string } }
export class AccessError extends Error {}

export async function accessSettings(ctx: Actor) {
  if (!(await isOrgOwner(ctx))) throw new AccessError("Only owners can manage site access.")
  const { modules } = await getFeatures(ctx.orgId)
  const people = await db.execute<{
    id: string
    name: string
    role: string
    email: string
    grants: Assignment[] | null
    revision: number
  }>(sql`
 select m.id,u.name,u.email,m.role,p.grants,coalesce(p.revision,0) revision from member m join "user" u on u.id=m.user_id
 left join retail_profile p on p.member_id=m.id and p.org_id=m.organization_id
 where m.organization_id=${ctx.orgId} and not 'owner'=any(string_to_array(replace(m.role,' ',''),',')) order by u.name`)
  const branches = await db.execute<{ id: string; name: string }>(
    sql`select id,name from retail_branch where org_id=${ctx.orgId} order by name`,
  )
  const sites = await db.execute<{
    id: string
    kind: "register" | "location"
    name: string
    branch: string | null
  }>(
    sql`select id,kind,name,branch_id as branch from retail_site where org_id=${ctx.orgId} and ((kind='register' and ${modules.pos}) or (kind='location' and ${modules.inventory})) order by kind,name`,
  )
  return {
    people: Array.from(people),
    branches: Array.from(branches),
    sites: Array.from(sites),
    orgId: ctx.orgId,
    pos: modules.pos,
    inventory: modules.inventory,
  }
}

const assignment = z
  .object({
    kind: z.enum(["organization", "branch", "register", "location"]),
    target: z.uuid(),
    rights: z
      .array(z.enum(Object.keys(RIGHTS) as [keyof typeof RIGHTS, ...(keyof typeof RIGHTS)[]]))
      .max(12),
  })
  .refine(
    (g) =>
      validRights(g.rights) &&
      g.rights.every(
        (r) =>
          g.kind === "branch" ||
          g.kind === "organization" ||
          r.startsWith(g.kind === "register" ? "pos." : "inventory."),
      ),
  )
const changeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("branch"), name: z.string().trim().min(1).max(80) }),
  z.object({
    type: z.literal("site"),
    id: z.uuid(),
    kind: z.enum(["register", "location"]),
    before: z.uuid().nullable(),
    branch: z.uuid().nullable(),
  }),
  z.object({
    type: z.literal("profile"),
    id: z.uuid(),
    revision: z.number().int().nonnegative(),
    grants: z.array(assignment).max(100).nullable(),
  }),
])
export type AccessChange = z.input<typeof changeSchema>
export async function changeAccess(ctx: Actor, input: AccessChange) {
  const parsed = changeSchema.safeParse(input)
  if (!parsed.success)
    throw new AccessError(
      "Choose a valid scope and permissions. Include read access and request access for direct posting.",
    )
  const v = parsed.data
  const org = ctx.orgId
  const stale = () =>
    new AccessError("Access changed or the selection is unavailable. Refresh and try again.")
  return db
    .transaction(async (tx) => {
      if (!(await isOrgOwner(ctx, tx))) throw new AccessError("Only owners can manage site access.")
      await tx.execute(
        sql`insert into org_features(org_id,settings) values(${org},'{}') on conflict do nothing`,
      )
      await tx.execute(sql`select org_id from org_features where org_id=${org} for update`)
      const { modules } = await getFeatures(org, tx)
      let target: string
      let before: unknown = null
      if (v.type === "branch") {
        const [row] = await tx.execute<{ id: string }>(
          sql`insert into retail_branch(org_id,name) values(${org},${v.name}) returning id`,
        )
        if (!row) throw stale()
        target = row.id
      } else if (v.type === "site") {
        if (!(v.kind === "register" ? modules.pos : modules.inventory)) throw stale()
        const updated = await tx.execute(
          sql`update retail_site set branch_id=${v.branch} where org_id=${org} and kind=${v.kind} and id=${v.id} and branch_id is not distinct from ${v.before}::uuid returning id`,
        )
        if (!updated.length) throw stale()
        target = v.id
        before = v.before
      } else {
        const [person] = await tx.execute<{ revision: number; grants: Assignment[] | null }>(sql`
    select coalesce(p.revision,0) revision,p.grants from member m left join retail_profile p on m.id=p.member_id
    where m.id=${v.id} and m.organization_id=${org} and not 'owner'=any(string_to_array(replace(m.role,' ',''),',')) for update of m`)
        if (!person || person.revision !== v.revision) throw stale()
        before = person.grants
        if (v.grants === null) {
          if (!person.revision) throw stale()
          await tx.execute(
            sql`delete from retail_profile where org_id=${org} and member_id=${v.id}`,
          )
        } else {
          for (const g of v.grants) {
            if (
              g.rights.some((r) => !(r.startsWith("pos.") ? modules.pos : modules.inventory)) &&
              !person.grants?.some(
                (prev) =>
                  prev.kind === g.kind &&
                  prev.target === g.target &&
                  g.rights.every((r) => prev.rights.includes(r)),
              )
            )
              throw stale()
          }
          await tx.execute(sql`insert into retail_profile(member_id,org_id,grants) values(${v.id},${org},${JSON.stringify(v.grants)}::jsonb)
       on conflict(member_id) do update set grants=excluded.grants,revision=retail_profile.revision+1`)
        }
        target = v.id
      }
      await tx.insert(auditLog).values({
        orgId: org,
        actorId: ctx.user.id,
        actorName: ctx.user.name,
        actorEmail: ctx.user.email,
        action: "retail_access." + v.type,
        targetType: v.type,
        targetId: target,
        summary:
          v.type === "branch"
            ? "Created branch " + v.name
            : v.type === "site"
              ? "Updated branch assignment"
              : v.grants === null
                ? "Restored account roles"
                : "Updated scoped retail permissions",
        metadata: { before, change: v },
      })
      return target
    })
    .catch((e) => {
      if (e.cause?.code === "23505") throw new AccessError("That branch name is already in use.")
      if (["23514", "23503"].includes(e.cause?.code)) throw stale()
      throw e
    })
}
