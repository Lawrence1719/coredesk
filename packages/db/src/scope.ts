import { type SQLWrapper, sql } from "drizzle-orm"
import { db } from "./index"

type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]
export type ScopedOrg = { orgId: string; user?: { id: string } }
type Actor = { orgId: string; user: { id: string } }

/** Unauthenticated public callers must never supply a user. Org-only contexts
 * are reserved for trusted system aggregates, not interactive pages. */
export function siteFilter(ctx: ScopedOrg, ability: string, column: SQLWrapper) {
  return ctx.user
    ? sql`retail_has(${ctx.orgId}::uuid,${ctx.user.id}::uuid,${ability},${column})`
    : sql`true`
}

export async function scopedAccess(
  ctx: Actor,
  ability: string,
  site: string | null = null,
  t: Db = db,
) {
  const [row] = await t.execute<{ scoped: boolean; allowed: boolean }>(sql`
 select retail_scoped(${ctx.orgId}::uuid,${ctx.user.id}::uuid) scoped,
 retail_has(${ctx.orgId}::uuid,${ctx.user.id}::uuid,${ability},${site}::uuid) allowed`)
  if (!row) throw new Error("Missing scope result")
  return row
}

export function reviewFilter(
  orgId: string,
  actor: string | SQLWrapper,
  kind: string | SQLWrapper,
  payload: Record<string, unknown> | SQLWrapper,
  right: string,
) {
  const value =
    "getSQL" in payload && typeof payload.getSQL === "function"
      ? payload
      : sql`${JSON.stringify(payload)}::jsonb`
  return sql`retail_permitted(${orgId}::uuid,${actor}::uuid,${kind},${value},${right})`
}
