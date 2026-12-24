import "server-only"
import { can } from "@templates/auth/guards"
import { scopedAccess } from "@templates/db/scope"
import { listLeave } from "@templates/hr"
import { inventorySummary } from "@templates/inventory"
import { listRegisters } from "@templates/pos"
import type { DateRange } from "@templates/reports"
import {
  activityByAction,
  activityMetric,
  computeBreakdowns,
  computeMetrics,
  invitesMetric,
  membersMetric,
  mostActivePeople,
  newMembersMetric,
  recentActivity,
} from "@templates/reports/server"
import type { NavItem } from "@templates/shell"
import { myTaskCounts } from "@templates/tasks"
import {
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  ListChecks,
  PackageSearch,
  Stamp,
  Store,
} from "lucide-react"
import { moduleMetrics } from "@/config/dashboard"
import { nav } from "@/config/nav"
import { approvalQueues } from "./approval-queues"
import { businessSetup } from "./business-setup"
import { cashReport } from "./cash-report"
import { deskAccess } from "./desk-access"

type Desk = Awaited<ReturnType<typeof deskAccess>>

// The CSV and the page must make identical decisions before querying a table.
async function dashboardReports(range: DateRange) {
  const desk = await deskAccess()
  const { allowed, features } = desk
  const { scoped } = await scopedAccess(desk, "pos.read")
  const tiles = moduleMetrics(desk)
  // Neither audit summaries nor the ledger carry a reliable site key.
  const activity =
    !scoped &&
    allowed.includes("/settings/audit-log") &&
    Object.values(features.modules).every(Boolean)
  if (!scoped) {
    const [team, invite] = await Promise.all([
      can({ member: ["update"] }),
      can({ invitation: ["create"] }),
    ])
    if (team) tiles.push(membersMetric, newMembersMetric)
    if (invite) tiles.push(invitesMetric)
    if (activity) tiles.push(activityMetric)
  }
  return { desk, metrics: computeMetrics(tiles, desk.orgId, range), activity, scoped }
}

export async function dashboardMetrics(range: DateRange) {
  return (await dashboardReports(range)).metrics
}

type Alert = Pick<NavItem, "href" | "title" | "icon"> & { count: number }

export async function approvalWork(desk: Desk, workspace?: "inventory" | "pos") {
  const { review, execution, ready } = await approvalQueues(desk)
  const matches = (r: { docType: string }) =>
    !workspace || r.docType === (workspace === "inventory" ? "stock_variance" : "pos_refund")
  return {
    review: review.filter(matches).length,
    execution: execution.filter(matches).length,
    ready: ready.filter(matches).length,
  }
}

async function currentWork(desk: Desk, scoped: boolean) {
  const { allowed, user, features } = desk
  const pos = allowed.includes("/pos")
  const inventory = allowed.includes("/inventory")
  const [{ review, execution, ready }, stock, tasks, setup, registers, leave] = await Promise.all([
    approvalWork(desk),
    inventory ? inventorySummary(desk) : null,
    allowed.includes("/tasks") ? myTaskCounts(desk, user.id, features.business.timeZone) : null,
    allowed.includes("/settings/setup") ? businessSetup(desk) : null,
    pos ? can({ pos: ["sell"] }).then((ok) => (ok ? listRegisters(desk) : [])) : [],
    allowed.includes("/hr/leave") ? listLeave(desk, { status: "pending" }) : [],
  ])
  const alerts: Alert[] = []
  function add(count: number | undefined, title: string, href: string, icon: Alert["icon"]) {
    if (count) alerts.push({ count, title, href, icon })
  }
  add(review, "Waiting for your approval", "/approvals#review", Stamp)
  add(execution, "Approved and ready to complete", "/approvals#complete", ClipboardCheck)
  add(ready, "Your approved transactions to complete", "/approvals#mine", ClipboardCheck)
  add(
    leave.filter((r) => r.employeeUserId !== user.id).length,
    "Leave requests to review",
    "/hr/leave",
    CalendarDays,
  )
  add(tasks?.overdue, "Overdue tasks", "/tasks", ClipboardList)
  add(tasks?.dueToday, "Tasks due today", "/tasks", ClipboardList)
  add(stock?.out, "Out of stock", "/inventory?stock=out", PackageSearch)
  add(stock?.low, "Low stock", "/inventory?stock=low", PackageSearch)
  add(
    setup?.steps.filter((s) => !s.complete).length,
    "Business setup steps left",
    "/settings/setup",
    ListChecks,
  )

  const shortcuts: NavItem[] = []
  const tills = registers.filter((r) => r.canOperate)
  const till = tills.find((r) => r.shiftId) ?? tills[0]
  if (till && (tills.length === 1 || till.shiftId)) {
    shortcuts.push({
      href: "/pos/till/" + till.id,
      title:
        (till.shiftId ? (scoped ? "Resume till · " : "Go to till · ") : "Open till · ") + till.name,
      icon: Store,
    })
  }
  const links = nav.flatMap((group) => group.items).filter((i) => allowed.includes(i.href))
  // Prefer a mix of workspaces over the first four subpages of one module.
  const destinations = [
    ...new Set([
      ...(!shortcuts.length ? ["/pos"] : []),
      "/inventory",
      "/tasks",
      "/hr/me",
      ...links
        .filter((i) => i.feature && i.href !== "/pos" && !i.href.endsWith("/overview"))
        .map((i) => i.href),
      "/approvals",
      "/notifications",
      "/settings/profile",
    ]),
  ]
  for (const href of destinations) {
    if (shortcuts.length >= 4) break
    const item = links.find((i) => i.href === href)
    if (item) shortcuts.push(item)
  }
  return { alerts, shortcuts }
}

export async function loadDashboard(range: DateRange) {
  const { desk, metrics: periodMetrics, activity, scoped } = await dashboardReports(range)
  const { orgId } = desk
  const [work, metrics, money, breakdowns, recent] = await Promise.all([
    currentWork(desk, scoped),
    periodMetrics,
    scoped ? null : cashReport(desk, range).then((report) => report?.series ?? null),
    activity ? computeBreakdowns([activityByAction, mostActivePeople], orgId, range) : [],
    activity ? recentActivity(orgId) : [],
  ])
  return { ...work, metrics, money, breakdowns, recent, scoped, name: desk.user.name }
}
