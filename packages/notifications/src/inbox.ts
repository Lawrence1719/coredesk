import "server-only"

import { db } from "@templates/db"
import { notification } from "@templates/db/schema"
import { and, count, desc, eq, getTableColumns, inArray, isNull, lt, sql } from "drizzle-orm"

/**
 * Every function takes the session's userId AND orgId and filters by both,
 * so a user only ever sees or changes their own notifications in the active org.
 */
type Owner = { userId: string; orgId: string; types?: string[] }
const own = ({ userId, orgId, types }: Owner) =>
  and(
    eq(notification.userId, userId),
    eq(notification.orgId, orgId),
    types && inArray(notification.type, types),
  )

// Older leave notices appended the employee's reason to a date range.
// Project the same safe text for display and search (including result counts).
const inboxBody = sql<string | null>`case when ${notification.type} = 'leave.requested'
  then substring(${notification.body} from '^[0-9]{4}-[0-9]{2}-[0-9]{2}(?: to [0-9]{4}-[0-9]{2}-[0-9]{2})?')
  else ${notification.body} end`

type Filter = { unreadOnly?: boolean; q?: string }
function matching(owner: Owner, opts: Filter) {
  return and(
    own(owner),
    opts.unreadOnly ? isNull(notification.readAt) : undefined,
    opts.q
      ? sql`strpos(lower(${notification.title} || ' ' || coalesce(${inboxBody}, '')), lower(${opts.q})) > 0`
      : undefined,
  )
}

export async function notificationCount(owner: Owner, opts: Filter = {}) {
  const [row] = await db.select({ n: count() }).from(notification).where(matching(owner, opts))
  return row?.n ?? 0
}

export async function listNotifications(
  owner: Owner,
  opts: Filter & { limit?: number; before?: Date; offset?: number } = {},
) {
  const limit = Math.min(opts.limit ?? 20, 100)
  return db
    .select({ ...getTableColumns(notification), body: inboxBody })
    .from(notification)
    .where(
      and(matching(owner, opts), opts.before ? lt(notification.createdAt, opts.before) : undefined),
    )
    .orderBy(desc(notification.createdAt), desc(notification.id))
    .limit(limit)
    .offset(opts.offset ?? 0)
}

export async function unreadCount(owner: Owner) {
  return notificationCount(owner, { unreadOnly: true })
}

/** Marks the given notifications (or all) read. IDs belonging to anyone else are ignored. */
export async function markRead(owner: Owner, ids: string[] | "all") {
  if (ids !== "all" && ids.length === 0) return 0
  const rows = await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(
      and(
        own(owner),
        isNull(notification.readAt),
        ids === "all" ? undefined : inArray(notification.id, ids),
      ),
    )
    .returning({ id: notification.id })
  return rows.length
}
