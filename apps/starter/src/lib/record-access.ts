import "server-only"
import { can } from "@templates/auth/guards"
import { db } from "@templates/db"
import {
  booking,
  catalogItem,
  customer,
  employee,
  expense,
  file,
  invoice,
  job,
  membership,
  posSale,
  posSettings,
  posShift,
  product,
  project,
  purchaseOrder,
  purchaseRequisition,
  salesOrder,
  supplierBill,
  task,
  workOrder,
} from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import { and, eq, isNull, or, type SQLWrapper, sql } from "drizzle-orm"
import { z } from "zod"
import { deskAccess } from "./desk-access"

// Keep the attachment namespace distinct even when two modules share a table.
const targets = {
  customer: [customer, "/customers"],
  supplier: [customer, "/purchasing/suppliers"],
  product: [product, "/inventory"],
  product_image: [product, "/inventory"],
  recipe: [product, "/production/recipes"],
  task: [task, "/tasks"],
  project: [project, "/projects"],
  invoice: [invoice, "/invoices"],
  sales_order: [salesOrder, "/orders"],
  booking: [booking, "/bookings"],
  membership: [membership, "/memberships"],
  employee: [employee, "/hr"],
  job: [job, "/jobs"],
  expense: [expense, "/expenses"],
  supplier_bill: [supplierBill, "/payables"],
  purchase_order: [purchaseOrder, "/purchasing/orders"],
  purchase_requisition: [purchaseRequisition, "/purchasing/requests"],
  work_order: [workOrder, "/production/work-orders"],
  pos_sale: [posSale, "/pos/sales"],
  pos_shift: [posShift, "/pos/shifts"],
  catalog_item: [catalogItem, "/pos"],
} as const
export type RecordKind = keyof typeof targets
type Desk = Awaited<ReturnType<typeof deskAccess>>

export function activeCatalog(orgId: string, currency: string) {
  return and(
    eq(catalogItem.orgId, orgId),
    eq(catalogItem.status, "active"),
    sql`${catalogItem.currency}=coalesce((select ${posSettings.currency} from ${posSettings} where ${posSettings.orgId}=${orgId}),${currency})`,
  )
}

async function targetCondition(desk: Desk, type: RecordKind, id: string | SQLWrapper) {
  const [table, route] = targets[type]
  if (!desk.allowed.includes(route) || !desk.allowed.includes("/files")) return null
  const { orgId, user } = desk
  // Private employee documents are not directory information.
  if (type === "employee" && !(await can({ hr: ["read", "manage"] }))) return null
  const scope =
    type === "expense" && !(await can({ expense: ["read"] }))
      ? eq(expense.submittedBy, user.id)
      : type === "pos_sale"
        ? siteFilter(desk, "pos.read", posSale.registerId)
        : type === "pos_shift"
          ? siteFilter(desk, "pos.read", posShift.registerId)
          : type === "customer"
            ? eq(customer.isCustomer, true)
            : type === "supplier"
              ? eq(customer.isSupplier, true)
              : type === "catalog_item"
                ? activeCatalog(orgId, desk.features.business.currency)
                : undefined
  const sameId = typeof id === "string" ? eq(table.id, id) : sql`${table.id}::text = ${id}`
  return sql`exists(select 1 from ${table} where ${and(eq(table.orgId, orgId), sameId, scope)})`
}

export async function canAccessAttachment(orgId: string, target: { type: string; id: string }) {
  if (!Object.hasOwn(targets, target.type) || !z.uuid().safeParse(target.id).success) return false
  const desk = await deskAccess()
  if (desk.orgId !== orgId) return false
  const condition = await targetCondition(desk, target.type as RecordKind, target.id)
  if (!condition) return false
  const [row] = await db.execute<{ allowed: boolean }>(sql`select ${condition} as allowed`)
  return row?.allowed === true
}

/** Apply before sorting/limiting in both Files and global search. */
export async function visibleFiles(desk: Desk) {
  const conditions = await Promise.all(
    (Object.keys(targets) as RecordKind[]).map(async (type) => {
      const visible = await targetCondition(desk, type, file.attachedToId)
      return visible ? and(eq(file.attachedToType, type), visible) : undefined
    }),
  )
  return or(and(isNull(file.attachedToType), isNull(file.attachedToId)), ...conditions)
}
