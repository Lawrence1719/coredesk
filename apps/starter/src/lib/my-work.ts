import "server-only"
import { DOC_TYPE_LABELS } from "@templates/approvals"
import { formatMoney, today } from "@templates/core"
import { db } from "@templates/db"
import { task } from "@templates/db/schema"
import { listLeave } from "@templates/hr"
import { PRIORITY_LABELS, PRIORITY_RANK, STATUS_LABELS } from "@templates/tasks"
import { and, eq, ne } from "drizzle-orm"
import { formatLongDay, formatRange } from "@/components/hr-format"
import { approvalQueues } from "./approval-queues"
import { deskAccess } from "./desk-access"

export const workTypes = ["all", "tasks", "review", "complete"] as const
export type WorkType = (typeof workTypes)[number]
type WorkItem = {
  id: string
  type: Exclude<WorkType, "all">
  title: string
  detail: string
  when: string
  href: string
  action: string
  rank: number
  date: string
  priority: number
}
type Filters = { type?: unknown; q?: unknown; page?: unknown }
const pageSize = 20

export async function loadMyWork(filters: Filters = {}) {
  const desk = await deskAccess()
  const { allowed, user, orgId, features } = desk
  const day = today(features.business.timeZone)
  const [tasks, leave, { review, execution, ready, canComplete }] = await Promise.all([
    allowed.includes("/tasks")
      ? db
          .select({
            id: task.id,
            title: task.title,
            due: task.dueOn,
            status: task.status,
            priority: task.priority,
          })
          .from(task)
          .where(and(eq(task.orgId, orgId), eq(task.assigneeId, user.id), ne(task.status, "done")))
      : [],
    allowed.includes("/hr/leave") ? listLeave(desk, { status: "pending" }) : [],
    approvalQueues(desk),
  ])
  const items: WorkItem[] = []
  for (const t of tasks) {
    const late = !!t.due && t.due < day
    items.push({
      id: t.id,
      type: "tasks",
      title: t.title,
      href: "/tasks/" + t.id,
      action: "Open task",
      detail: STATUS_LABELS[t.status] + " · " + PRIORITY_LABELS[t.priority] + " priority",
      when: !t.due
        ? "No due date"
        : late
          ? "Overdue · " + formatLongDay(t.due)
          : t.due === day
            ? "Due today"
            : "Due " + formatLongDay(t.due),
      rank: late ? 0 : t.due === day ? 1 : 4,
      date: t.due ?? "9999-12-31",
      priority: PRIORITY_RANK[t.priority],
    })
  }
  for (const r of leave) {
    if (r.employeeUserId === user.id) continue
    items.push({
      id: r.id,
      type: "review",
      title: r.employeeName + " · Leave request",
      detail: formatRange(r.startDay, r.endDay, r.halfDay),
      when: "Requested " + formatLongDay(today(features.business.timeZone, r.createdAt)),
      href: "/hr/leave#leave-" + r.id,
      action: "Review leave",
      rank: 3,
      date: r.createdAt.toISOString(),
      priority: 0,
    })
  }
  for (const r of [...review, ...execution, ...ready]) {
    const complete = r.status === "approved"
    const stamp = complete ? (r.decidedAt ?? r.createdAt) : r.createdAt
    const amount = formatMoney(r.amountCents, r.currency)
    const requester = r.requesterId === user.id ? "You" : (r.requesterName ?? "Team member")
    items.push({
      id: r.id,
      type: complete ? "complete" : "review",
      title: r.title.startsWith(amount + " · ") ? r.title.slice(amount.length + 3) : r.title,
      detail: [
        DOC_TYPE_LABELS[r.docType],
        requester,
        r.docType === "production_time"
          ? "Card time"
          : r.docType === "production_release"
            ? "Draft v" + r.category
            : amount,
        !complete && r.steps.length > 1
          ? "Step " + (r.currentStep + 1) + " of " + r.steps.length
          : null,
      ]
        .filter(Boolean)
        .join(" · "),
      when:
        (complete ? "Approved " : "Requested ") +
        formatLongDay(today(features.business.timeZone, stamp)),
      href: "/approvals#" + (complete ? "complete-" : "review-") + r.id,
      action: !complete ? "Review" : r.docType === "pos_refund" ? "Complete refund" : "Apply count",
      rank: complete ? 2 : 3,
      date: stamp.toISOString(),
      priority: 0,
    })
  }
  const modules = features.modules
  const retail = allowed.includes("/pos") || allowed.includes("/inventory")
  const tabs = workTypes.filter((t) => {
    if (t === "tasks") return allowed.includes("/tasks")
    if (t === "complete") return canComplete
    if (t === "review")
      return (
        review.length > 0 ||
        allowed.includes("/hr/leave") ||
        retail ||
        modules.purchasing ||
        modules.payables ||
        modules.expenses
      )
    return true
  })
  const type = tabs.find((t) => t === filters.type) ?? "all"
  const q = typeof filters.q === "string" ? filters.q.trim().slice(0, 120) : ""
  const term = q.toLowerCase()
  const matches = items.filter(
    (r) =>
      !term || [r.title, r.detail, r.action, r.when].some((s) => s.toLowerCase().includes(term)),
  )
  const counts = { all: matches.length, tasks: 0, review: 0, complete: 0 }
  for (const item of matches) counts[item.type]++
  const selected = matches.filter((r) => type === "all" || type === r.type)
  selected.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.date.localeCompare(b.date) ||
      b.priority - a.priority ||
      a.id.localeCompare(b.id),
  )
  const pages = Math.max(1, Math.ceil(selected.length / pageSize))
  const requested = typeof filters.page === "string" ? Number(filters.page) : 1
  const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(requested, pages)) : 1
  const rows = selected.slice((page - 1) * pageSize, page * pageSize)
  return { rows, counts, q, type, tabs, page, pages, total: items.length }
}
