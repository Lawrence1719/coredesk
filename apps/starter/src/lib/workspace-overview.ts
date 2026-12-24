import "server-only"

import { AuthError } from "@templates/auth/guards"
import { db } from "@templates/db"
import {
  employee,
  member,
  purchaseRequisition,
  stockMovement,
  timeEntry,
  workspacePreference,
} from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import { KIND_LABELS } from "@templates/inventory"
import { parseRange } from "@templates/reports"
import { computeMetrics, countMetric } from "@templates/reports/server"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { moduleMetrics } from "@/config/dashboard"
import {
  defaultLayout,
  isWorkspace,
  layoutFor,
  type Section,
  sections,
  type Workspace,
  workspaces,
} from "@/config/workspace-overview"
import { cashReport } from "./cash-report"
import { deskAccess } from "./desk-access"
import { financePanels, salesPanels } from "./overviews/commercial"
import { hrPanels, purchasingPanels } from "./overviews/operations"
import { retailPanels } from "./overviews/retail"
import type { Desk, Panels } from "./overviews/types"

function panelsFor(key: Workspace, desk: Desk): Panels | Promise<Panels> {
  switch (key) {
    case "inventory":
    case "pos":
      return retailPanels(key, desk)
    case "sales":
      return salesPanels(desk)
    case "finance":
      return financePanels(desk)
    case "hr":
      return hrPanels(desk)
    case "purchasing":
      return purchasingPanels(desk)
  }
}

const sectionList = z
  .array(z.enum(sections))
  .max(sections.length)
  .refine((items) => new Set(items).size === items.length)
const layoutSchema = z.strictObject({
  order: sectionList.refine((items) => items.length === sections.length),
  hidden: sectionList.refine((items) => items.length < sections.length),
  range: z.enum(["7d", "30d", "90d"]),
})

async function access(key: Workspace) {
  const desk = await deskAccess()
  if (!desk.allowed.includes("/" + key + "/overview")) throw new AuthError("Forbidden", 403)
  const [membership] = await db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, desk.orgId), eq(member.userId, desk.user.id)))
  if (!membership) throw new AuthError("Forbidden", 403)
  return { desk, memberId: membership.id }
}

export async function saveOverviewLayout(key: unknown, expectedMember: unknown, input: unknown) {
  if (!isWorkspace(key))
    return { ok: false, error: "Choose a valid layout with at least one section." } as const
  try {
    const { memberId, desk } = await access(key)
    const withApprovals = !!(await panelsFor(key, desk)).approvals
    const parsed = layoutSchema.extend({ order: sectionList }).safeParse(input)
    const expected = layoutFor(defaultLayout, withApprovals).order
    if (
      !parsed.success ||
      parsed.data.order.length !== expected.length ||
      !expected.every((id) => parsed.data.order.includes(id)) ||
      parsed.data.hidden.some((id) => !expected.includes(id)) ||
      parsed.data.hidden.length >= expected.length
    )
      return { ok: false, error: "Choose a valid layout with at least one section." } as const
    // Persist the complete set, even when the current role has no review panel.
    if (!withApprovals) parsed.data.order.push("approvals")
    if (memberId !== expectedMember) throw new AuthError("Forbidden", 403)
    await db
      .insert(workspacePreference)
      .values({ memberId, workspace: key, layout: parsed.data })
      .onConflictDoUpdate({
        target: [workspacePreference.memberId, workspacePreference.workspace],
        set: { layout: parsed.data },
      })
    return { ok: true } as const
  } catch (e) {
    if (e instanceof AuthError)
      return {
        ok: false,
        error: "Your access changed. Reload this workspace before saving.",
      } as const
    throw e
  }
}

function metricsFor(key: Workspace, desk: Desk) {
  const metrics = moduleMetrics({
    ...desk,
    allowed: desk.allowed.filter((href) => workspaces[key].sources.includes(href)),
  })
  if (key === "inventory") {
    for (const kind of ["receive", "issue", "count"] as const)
      metrics.push(
        countMetric({
          id: kind,
          label: KIND_LABELS[kind],
          table: stockMovement,
          orgCol: stockMovement.orgId,
          dateCol: stockMovement.createdAt,
          filter: and(
            siteFilter(desk, "inventory.read", stockMovement.locationId),
            eq(stockMovement.kind, kind),
          ),
          goodDirection: "neutral",
        }),
      )
  }
  if (key === "purchasing")
    metrics.push(
      countMetric({
        id: "requisitions",
        label: "Purchase requests",
        table: purchaseRequisition,
        orgCol: purchaseRequisition.orgId,
        dateCol: purchaseRequisition.createdAt,
      }),
    )
  if (key === "hr") {
    const team = desk.allowed.includes("/hr/time")
    metrics.push(
      countMetric({
        id: "clock-ins",
        label: team ? "Clock-ins" : "My clock-ins",
        table: timeEntry,
        orgCol: timeEntry.orgId,
        dateCol: timeEntry.clockIn,
        filter: team
          ? undefined
          : inArray(
              timeEntry.employeeId,
              db
                .select({ id: employee.id })
                .from(employee)
                .where(and(eq(employee.orgId, desk.orgId), eq(employee.userId, desk.user.id))),
            ),
      }),
    )
  }
  return metrics
}

export async function financeExport(range: ReturnType<typeof parseRange>) {
  const { desk } = await access("finance")
  return cashReport(desk, range)
}

export async function loadOverview(key: Workspace, period?: unknown) {
  const { desk, memberId } = await access(key)
  const [pref] = await db
    .select({ layout: workspacePreference.layout })
    .from(workspacePreference)
    .where(and(eq(workspacePreference.memberId, memberId), eq(workspacePreference.workspace, key)))
  const panels = await panelsFor(key, desk)
  const layout = layoutFor(
    layoutSchema.safeParse(pref?.layout).data ?? defaultLayout,
    !!panels.approvals,
  )
  const range = parseRange(layoutSchema.shape.range.safeParse(period).data ?? layout.range)
  const visible = (section: Section) => !layout.hidden.includes(section)
  const [stats, workList, recentList, approvals, metrics, action, cash] = await Promise.all([
    visible("summary") ? panels.summary() : null,
    visible("work") ? panels.work() : null,
    visible("recent") ? panels.recent() : null,
    visible("approvals") && panels.approvals ? panels.approvals() : null,
    visible("trends") ? computeMetrics(metricsFor(key, desk), desk.orgId, range) : null,
    panels.action(),
    key === "finance" && visible("trends") ? cashReport(desk, range) : null,
  ])
  return {
    memberId,
    layout,
    range,
    cash,
    summary: stats,
    work: workList,
    recent: recentList,
    approvals,
    metrics,
    action,
  }
}
