import "server-only"

import { inbox } from "@templates/approvals"
import { AuthError } from "@templates/auth/guards"
import { addDays, today } from "@templates/core"
import { db } from "@templates/db"
import { member, task, workspacePreference } from "@templates/db/schema"
import { listLeave } from "@templates/hr"
import {
  listNotifications,
  markRead,
  type NotificationType,
  notificationCount,
  unreadCount,
} from "@templates/notifications"
import { and, count, eq, inArray, lt, ne, sql } from "drizzle-orm"
import { cache } from "react"
import { z } from "zod"
import { deskAccess } from "./desk-access"

const exceptions = new Set([
  "stock.low",
  "pos.cash_variance",
  "order.cancelled",
  "booking.cancelled",
])

// One current audience for the bell, history, search, counts and bulk read.
// Delivery is historical; a message never grants access to the linked action.
export const centerAccess = cache(async () => {
  const desk = await deskAccess()
  const {
    orgId,
    user,
    allowed,
    features: { modules },
  } = desk
  const [m] = await db
    .select({
      id: member.id,
      role: member.role,
      scoped: sql<boolean>`retail_scoped(${orgId}::uuid,${user.id}::uuid)`,
    })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, user.id)))
  if (!m) throw new AuthError("Forbidden", 403)
  const lead = m.role.split(",").some((role) => role === "owner" || role === "admin")
  const can = (path: string) => allowed.includes(path)
  const reviews =
    modules.expenses || modules.payables || modules.purchasing || modules.inventory || modules.pos
  const visible: Record<NotificationType, boolean> = {
    "member.joined": lead,
    "member.role_changed": true,
    "member.removed": true,
    "form.submitted": can("/forms"),
    "crm.assigned": can("/customers") || can("/deals"),
    "deal.won": can("/deals") && lead,
    "task.assigned": can("/tasks"),
    "task.completed": can("/tasks"),
    "task.commented": can("/tasks"),
    "leave.requested": can("/hr/leave"),
    "leave.decided": can("/hr/me"),
    "leave.cancelled": can("/hr/me") || can("/hr/leave"),
    "approval.needed": reviews,
    "approval.decided": reviews,
    "quote.accepted": can("/invoices"),
    "invoice.paid": can("/invoices") && lead,
    "order.confirmed": can("/orders") && lead,
    "order.cancelled": can("/orders"),
    "booking.created": can("/bookings"),
    "booking.cancelled": can("/bookings"),
    // These existing lead-only notices contain org totals or unscoped drawer details.
    "stock.low": lead && !m.scoped && can("/inventory"),
    "pos.cash_variance": lead && !m.scoped && can("/pos/shifts"),
  }
  const types = (Object.keys(visible) as NotificationType[]).filter((t) => visible[t])
  const owner = { orgId, userId: user.id, types }
  return {
    desk,
    memberId: m.id,
    owner,
    importantOwner: { ...owner, types: types.filter((t) => exceptions.has(t)) },
    reviews,
  }
})

const kinds = ["overdue", "reviews", "important"] as const
type Kind = (typeof kinds)[number]
const labels = {
  overdue: "Overdue tasks",
  reviews: "Pending approvals",
  important: "Important updates",
}
const destinations = {
  overdue: "/my-work?type=tasks",
  reviews: "/my-work?type=review",
  important: "/notifications?filter=important",
}
const key = (kind: Kind) => "notifications-" + kind
const panel = z.object({ hidden: z.boolean(), until: z.iso.date().nullable() })

export async function reminderSettings(now = new Date()) {
  const { memberId, desk, owner, importantOwner, reviews } = await centerAccess()
  const day = today(desk.features.business.timeZone, now)
  const enabled = {
    overdue: desk.allowed.includes("/tasks"),
    reviews: reviews || desk.allowed.includes("/hr/leave"),
    important: importantOwner.types.length > 0,
  }
  const rows = await db
    .select()
    .from(workspacePreference)
    .where(
      and(
        eq(workspacePreference.memberId, memberId),
        inArray(workspacePreference.workspace, kinds.map(key)),
      ),
    )
  const settings = kinds
    .filter((k) => enabled[k])
    .map((kind) => {
      const saved = panel.safeParse(rows.find((r) => r.workspace === key(kind))?.layout).data
      const until = saved?.until && saved.until > day ? saved.until : null
      return {
        kind,
        label: labels[kind],
        href: destinations[kind],
        hidden: saved?.hidden ?? false,
        until,
      }
    })
  return { memberId, day, settings, types: owner.types }
}

export async function saveReminder(
  expected: unknown,
  kind: unknown,
  choice: unknown,
  now = new Date(),
) {
  const { memberId, day, settings } = await reminderSettings(now)
  const item = settings.find((s) => s.kind === kind)
  if (expected !== memberId || !item) throw new AuthError("Access changed", 403)
  const value = z.enum(["show", "tomorrow", "week", "off"]).parse(choice)
  const layout = {
    hidden: value === "off",
    until: value === "tomorrow" ? addDays(day, 1) : value === "week" ? addDays(day, 7) : null,
  }
  await db
    .insert(workspacePreference)
    .values({ memberId, workspace: key(item.kind), layout })
    .onConflictDoUpdate({
      target: [workspacePreference.memberId, workspacePreference.workspace],
      set: { layout },
    })
}

export async function markCenterRead(expected: string, ids: string[] | "all") {
  const { memberId, owner } = await centerAccess()
  if (expected !== memberId) throw new AuthError("Access changed", 403)
  return markRead(owner, ids)
}

async function liveReminders(important: number, now: Date) {
  const { desk, reviews } = await centerAccess()
  const { day, settings } = await reminderSettings(now)
  const active = settings.filter((s) => !s.hidden && !s.until)
  const rows = await Promise.all(
    active.map(async (item) => {
      let n = important
      if (item.kind === "overdue") {
        const [row] = await db
          .select({ n: count() })
          .from(task)
          .where(
            and(
              eq(task.orgId, desk.orgId),
              eq(task.assigneeId, desk.user.id),
              ne(task.status, "done"),
              lt(task.dueOn, day),
            ),
          )
        n = row?.n ?? 0
      } else if (item.kind === "reviews") {
        const [requests, leave] = await Promise.all([
          reviews ? inbox(desk) : [],
          desk.allowed.includes("/hr/leave") ? listLeave(desk, { status: "pending" }) : [],
        ])
        n = requests.length + leave.filter((r) => r.employeeUserId !== desk.user.id).length
      }
      return { ...item, count: n }
    }),
  )
  return rows.filter((r) => r.count > 0)
}

// The preview does not need a count of every historical event or a page window.
export async function loadPreview() {
  const { memberId, owner, importantOwner } = await centerAccess()
  const [items, unread, reminders] = await Promise.all([
    listNotifications(owner, { limit: 10 }),
    unreadCount(owner),
    unreadCount(importantOwner).then((n) => liveReminders(n, new Date())),
  ])
  return { memberId, items, unread, reminders }
}

type Filters = { filter?: unknown; q?: unknown; page?: unknown }
export async function loadCenter(params: Filters = {}, now = new Date()) {
  const { memberId, owner, importantOwner } = await centerAccess()
  const filter = params.filter === "unread" || params.filter === "important" ? params.filter : "all"
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : ""
  const audience = filter === "important" ? importantOwner : owner
  const opts = { unreadOnly: filter !== "all", q }
  const unread = unreadCount(owner)
  const important = unreadCount(importantOwner)
  const total =
    !q && filter === "important"
      ? important
      : !q && filter === "unread"
        ? unread
        : notificationCount(audience, opts)
  const limit = 20
  const [size, unreadTotal, importantTotal] = await Promise.all([total, unread, important])
  const pages = Math.max(1, Math.ceil(size / limit))
  const requested = typeof params.page === "string" ? Number(params.page) : 1
  const page = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1
  const [items, reminders] = await Promise.all([
    listNotifications(audience, { ...opts, limit, offset: (page - 1) * limit }),
    liveReminders(importantTotal, now),
  ])
  return {
    memberId,
    items,
    reminders,
    unread: unreadTotal,
    important: importantTotal,
    hasImportant: importantOwner.types.length > 0,
    filter,
    q,
    page,
    pages,
  }
}
