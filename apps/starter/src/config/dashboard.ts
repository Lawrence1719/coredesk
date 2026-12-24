import "server-only"
import { MODULE_PAGES } from "@templates/core/modules"
import { db } from "@templates/db"
import {
  booking,
  customer,
  deal,
  employee,
  expense,
  file,
  form,
  invoice,
  job,
  leaveRequest,
  membership,
  posSale,
  posShift,
  project,
  purchaseOrder,
  salesOrder,
  stockMovement,
  supplierBill,
  task,
  workOrder,
} from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import type { Metric } from "@templates/reports"
import { countMetric } from "@templates/reports/server"
import { and, eq, inArray, type SQL } from "drizzle-orm"
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core"

type CreatedTable = PgTable & { orgId: AnyPgColumn; createdAt: AnyPgColumn }
type Page = keyof typeof MODULE_PAGES

/** The page's permission is the minimum for each count. Narrower datasets
 * also carry a SQL predicate, never a post-fetch or client filter. */
export function moduleMetrics(ctx: { orgId: string; user: { id: string }; allowed: string[] }) {
  const metrics: Metric[] = []
  function add(page: Page, label: string, table: CreatedTable, filter?: SQL, id: string = page) {
    if (ctx.allowed.includes(MODULE_PAGES[page].href)) {
      metrics.push(
        countMetric({
          id,
          label,
          table,
          orgCol: table.orgId,
          dateCol: table.createdAt,
          filter,
          goodDirection: "neutral",
        }),
      )
    }
  }
  add("pos", "Sales receipts", posSale, siteFilter(ctx, "pos.read", posSale.registerId), "sales")
  add(
    "inventory",
    "Stock movements",
    stockMovement,
    siteFilter(ctx, "inventory.read", stockMovement.locationId),
    "movements",
  )
  if (ctx.allowed.includes(MODULE_PAGES.pos.href)) {
    metrics.push(
      countMetric({
        id: "shifts",
        label: "Shifts opened",
        table: posShift,
        orgCol: posShift.orgId,
        dateCol: posShift.openedAt,
        filter: siteFilter(ctx, "pos.read", posShift.registerId),
        goodDirection: "neutral",
      }),
    )
  }
  add("orders", "Orders created", salesOrder)
  add("bookings", "Bookings made", booking)
  add("invoicing", "Invoices created", invoice, eq(invoice.kind, "invoice"))
  add("customers", "New customers", customer, eq(customer.isCustomer, true))
  add("deals", "New deals", deal)
  add("memberships", "New memberships", membership)
  add("purchasing", "Purchase orders", purchaseOrder)
  add("payables", "Bills recorded", supplierBill)
  add("jobs", "Jobs created", job)
  add("production", "Work orders", workOrder)
  add("tasks", "New tasks assigned to me", task, eq(task.assigneeId, ctx.user.id))
  add("projects", "New projects", project)
  add("expenses", "My expenses", expense, eq(expense.submittedBy, ctx.user.id))
  add("files", "My uploads", file, eq(file.uploadedBy, ctx.user.id))
  add("forms", "New forms", form)
  add(
    "myTime",
    "My leave requests",
    leaveRequest,
    inArray(
      leaveRequest.employeeId,
      db
        .select({ id: employee.id })
        .from(employee)
        .where(and(eq(employee.orgId, ctx.orgId), eq(employee.userId, ctx.user.id))),
    ),
  )
  // The staff directory itself only requires self access; attendance requires HR read.
  if (ctx.allowed.includes("/hr/time")) add("hr", "New staff records", employee)
  return metrics
}
