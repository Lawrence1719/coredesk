import "server-only"
import { inbox } from "@templates/approvals"
import { can } from "@templates/auth/guards"
import { formatMoney } from "@templates/core"
import { db } from "@templates/db"
import { employee, hrSettings, leaveRequest, payrollRun, timeEntry } from "@templates/db/schema"
import { payrollFrequency } from "@templates/hr"
import { LEAVE_STATUS_LABELS } from "@templates/hr/definitions"
import {
  listOrders,
  listRequests,
  ORDER_STATUS_LABELS,
  purchasingSummary,
  RECEIVABLE,
  REQUEST_STATUS_LABELS,
} from "@templates/purchasing"
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import type { Desk, Panels } from "./types"

export function hrPanels(desk: Desk): Panels {
  const { orgId, user, allowed } = desk
  const team = allowed.includes("/hr/time")
  const approve = allowed.includes("/hr/leave")
  const person = eq(employee.userId, user.id)
  const leaveScope = and(eq(leaveRequest.orgId, orgId), approve ? undefined : person)
  const clockScope = and(eq(timeEntry.orgId, orgId), team ? undefined : person)
  const leaveHref = approve ? "/hr/leave" : "/hr/me"
  const clockHref = team ? "/hr/time" : "/hr/me"
  let waitingCount: Promise<number> | undefined
  const pending = () =>
    (waitingCount ??= db
      .select({ n: count() })
      .from(leaveRequest)
      .innerJoin(employee, eq(employee.id, leaveRequest.employeeId))
      .where(
        and(
          leaveScope,
          eq(employee.orgId, orgId),
          eq(leaveRequest.status, "pending"),
          approve ? sql`${employee.userId} is distinct from ${user.id}` : undefined,
        ),
      )
      .then(([row]) => row?.n ?? 0))
  return {
    async summary() {
      const [onDuty, waiting, headcount, payroll] = await Promise.all([
        db
          .select({ n: count() })
          .from(timeEntry)
          .innerJoin(employee, eq(employee.id, timeEntry.employeeId))
          .where(and(clockScope, isNull(timeEntry.clockOut))),
        pending(),
        team
          ? db.$count(employee, and(eq(employee.orgId, orgId), eq(employee.status, "active")))
          : null,
        allowed.includes("/hr/payroll")
          ? db
              .select({ week: payrollRun.week, frequency: payrollFrequency })
              .from(payrollRun)
              .where(
                and(
                  eq(payrollRun.orgId, orgId),
                  inArray(payrollRun.status, ["submitted", "approved"]),
                ),
              )
              .orderBy(payrollRun.week)
          : [],
      ])
      return [
        ...(headcount !== null
          ? [{ label: "Active employees", value: String(headcount), href: "/hr" }]
          : []),
        {
          label: team ? "Clocked in" : "My clock",
          value: team ? String(onDuty[0]?.n ?? 0) : onDuty[0]?.n ? "In" : "Out",
          href: clockHref,
        },
        {
          label: approve ? "Leave to review" : "My pending leave",
          value: String(waiting),
          href: leaveHref,
        },
        ...(payroll[0]
          ? [
              {
                label: "Open payroll periods",
                value: String(payroll.length),
                href: "/hr/payroll?week=" + payroll[0].week + "&frequency=" + payroll[0].frequency,
              },
            ]
          : []),
      ]
    },
    async work() {
      const requests = await db
        .select({
          id: leaveRequest.id,
          name: employee.name,
          start: leaveRequest.startDay,
          end: leaveRequest.endDay,
          status: leaveRequest.status,
        })
        .from(leaveRequest)
        .innerJoin(employee, eq(employee.id, leaveRequest.employeeId))
        .where(leaveScope)
        .orderBy(desc(eq(leaveRequest.status, "pending")), desc(leaveRequest.createdAt))
        .limit(5)
      return {
        href: leaveHref,
        empty: "No leave requests yet.",
        rows: requests.map((r) => ({
          id: r.id,
          title: r.name,
          detail: r.start === r.end ? r.start : r.start + " to " + r.end,
          value: LEAVE_STATUS_LABELS[r.status],
          href: leaveHref,
        })),
      }
    },
    async recent() {
      const [settings] = await db
        .select({ timeZone: hrSettings.timeZone })
        .from(hrSettings)
        .where(eq(hrSettings.orgId, orgId))
      const time = new Intl.DateTimeFormat("en", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: settings?.timeZone ?? desk.features.business.timeZone,
      })
      const rows = await db
        .select({
          id: timeEntry.id,
          name: employee.name,
          start: timeEntry.clockIn,
          end: timeEntry.clockOut,
        })
        .from(timeEntry)
        .innerJoin(employee, eq(employee.id, timeEntry.employeeId))
        .where(clockScope)
        .orderBy(desc(timeEntry.clockIn))
        .limit(5)
      return {
        href: clockHref,
        empty: "No time entries yet.",
        rows: rows.map((r) => ({
          id: r.id,
          title: r.name,
          detail: time.format(r.start),
          value: r.end
            ? Math.round((r.end.getTime() - r.start.getTime()) / 60000) + " min"
            : "Clocked in",
          href: clockHref,
        })),
      }
    },
    approvals: approve
      ? async () => ({ review: await pending(), execution: 0, ready: 0, href: leaveHref })
      : undefined,
    action: async () => (allowed.includes("/hr/setup") ? "/hr/employees/new" : "/hr/me"),
  }
}

export function purchasingPanels(desk: Desk): Panels {
  const { orgId } = desk
  return {
    async summary() {
      const s = await purchasingSummary(orgId)
      return [
        {
          label: "Requests to order",
          value: String(s.requestsToOrder),
          href: "/purchasing/requests?status=approved",
        },
        {
          label: "Orders awaiting approval",
          value: String(s.ordersWaiting),
          href: "/purchasing/orders?status=pending_approval",
        },
        {
          label: "Awaiting receipt",
          value: String(s.toReceive),
          href: "/purchasing/orders?status=open",
        },
      ]
    },
    async work() {
      const rows = await listOrders(orgId, { status: RECEIVABLE, limit: 5 })
      return {
        href: "/purchasing/orders?status=open",
        empty: "No orders are awaiting receipt.",
        rows: rows.map(({ po, supplierName }) => ({
          id: po.id,
          title: supplierName,
          detail: po.number + " · " + ORDER_STATUS_LABELS[po.status],
          value: formatMoney(po.totalCents, po.currency),
          href: "/purchasing/orders/" + po.id,
        })),
      }
    },
    async recent() {
      const rows = await listRequests(orgId, { limit: 5 })
      return {
        href: "/purchasing/requests",
        empty: "No purchase requests yet.",
        rows: rows.map(({ r }) => ({
          id: r.id,
          title: r.title,
          detail: r.number,
          value: REQUEST_STATUS_LABELS[r.status],
          href: "/purchasing/requests/" + r.id,
        })),
      }
    },
    async approvals() {
      const items = await inbox(desk)
      return {
        review: items.filter(
          (r) => r.docType === "purchase_requisition" || r.docType === "purchase_order",
        ).length,
        execution: 0,
        ready: 0,
      }
    },
    action: async () =>
      (await can({ purchase: ["request"] })) ? "/purchasing/requests/new" : null,
  }
}
