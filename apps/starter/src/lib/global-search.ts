import "server-only"
import { AuthError, can } from "@templates/auth/guards"
import { db } from "@templates/db"
import {
  bom,
  booking,
  catalogItem,
  customer,
  deal,
  employee,
  expense,
  file,
  form,
  formSubmission,
  goodsReceipt,
  invoice,
  job,
  leaveRequest,
  location,
  member,
  payrollRun,
  posSale,
  posShift,
  product,
  productionMachine,
  project,
  purchaseOrder,
  purchaseRequisition,
  purchaseReturn,
  salesOrder,
  membership as subscription,
  supplierBill,
  supplierCredit,
  supplierPayment,
  task,
  workOrder,
} from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm"
import type { PgColumn, PgTable } from "drizzle-orm/pg-core"
import { z } from "zod"
import { type SearchSource, searchSources } from "@/config/search"
import { deskAccess } from "./desk-access"
import { activeCatalog, visibleFiles } from "./record-access"

export const searchInput = z.strictObject({
  memberId: z.uuid(),
  q: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .refine((s) => !s.includes("\0")),
  category: z.enum(["All", ...Object.values(searchSources)]).default("All"),
  page: z.number().int().min(1).max(1000000).default(1),
})
const pageSize = 12
type Source = {
  table: PgTable & { id: PgColumn; orgId: PgColumn }
  label: string | SQL
  title: SQLWrapper
  routeId?: SQLWrapper
  reference?: PgColumn
  detail?: SQLWrapper
  match?: SQLWrapper[]
  customerId?: PgColumn
  where?: SQL
  destination?: (id: string, title: string) => string
}
type Row = { source: SearchSource; id: string; label: string; title: string; detail: string | null }

export async function searchRecords(input: unknown) {
  const { memberId, q, category, page } = searchInput.parse(input)
  const desk = await deskAccess()
  const { orgId, user, allowed, features } = desk
  const enabled = (route: SearchSource) =>
    allowed.includes(route) && (category === "All" || category === searchSources[route])
  const [membership, staffAccess, allExpenses] = await Promise.all([
    db
      .select({ id: member.id })
      .from(member)
      .where(
        and(eq(member.organizationId, orgId), eq(member.userId, user.id), eq(member.id, memberId)),
      ),
    enabled("/hr") && can({ hr: ["read"] }),
    enabled("/expenses") && can({ expense: ["read"] }),
  ])
  if (!membership.length) throw new AuthError("The active business changed. Reload Desk.", 403)

  // Only these fields can be matched or returned. In particular no private employee
  // data, attachment bytes, access tokens, prices, stock balances or drawer amounts.
  const sources: Record<SearchSource, Source> = {
    "/deals": {
      table: deal,
      label: "Deal",
      title: deal.title,
      reference: deal.businessRef,
      destination: (id) => "/deals#deal-" + id,
    },
    "/memberships": {
      table: subscription,
      label: "Membership",
      title: subscription.businessRef,
      detail: subscription.status,
    },
    "/inventory/locations": {
      table: location,
      label: "Location",
      title: location.name,
      reference: location.businessRef,
      where: siteFilter(desk, "inventory.read", location.id),
      destination: (id) => "/inventory/locations#location-" + id,
    },
    "/production/machines": {
      table: productionMachine,
      label: "Machine",
      title: productionMachine.name,
      reference: productionMachine.businessRef,
      where: sql`production_can(${productionMachine.orgId},${user.id},'read',${productionMachine.locationId})`,
      destination: (id) => "/production/machines#machine-" + id,
    },
    "/production/recipes": {
      table: bom,
      label: "Recipe",
      title: bom.businessRef,
      routeId: bom.productId,
    },
    "/pos/shifts": {
      table: posShift,
      label: "Shift",
      title: posShift.businessRef,
      detail: posShift.status,
      where: siteFilter(desk, "pos.read", posShift.registerId),
    },
    "/hr/leave": {
      table: leaveRequest,
      label: "Leave request",
      title: leaveRequest.businessRef,
      detail: leaveRequest.status,
      destination: (id) => "/hr/leave#leave-" + id,
    },
    "/hr/payroll": {
      table: payrollRun,
      label: "Payroll",
      title: payrollRun.businessRef,
      detail: payrollRun.week,
      routeId: sql`${payrollRun.week}::text || '&frequency=' || coalesce(${payrollRun.snapshot}->>'frequency','weekly')`,
      destination: (id) => "/hr/payroll?week=" + id,
    },
    "/payables/payments": {
      table: supplierPayment,
      label: "Supplier payment",
      title: supplierPayment.number,
      destination: (_, number) => "/payables/payments?q=" + encodeURIComponent(number),
    },
    "/payables/credits": {
      table: supplierCredit,
      label: "Supplier credit",
      title: supplierCredit.number,
      destination: (_, number) => "/payables/credits?q=" + encodeURIComponent(number),
    },
    "/customers": {
      table: customer,
      reference: customer.businessRef,
      label: "Customer",
      title: customer.name,
      detail: customer.email,
      match: [customer.email, customer.phone],
      where: eq(customer.isCustomer, true),
    },
    "/purchasing/suppliers": {
      table: customer,
      reference: customer.businessRef,
      label: "Supplier",
      title: customer.name,
      detail: customer.email,
      match: [customer.email, customer.phone],
      where: eq(customer.isSupplier, true),
    },
    "/hr": {
      table: employee,
      reference: staffAccess ? employee.businessRef : undefined,
      label: staffAccess ? "Employee" : "Directory",
      title: employee.name,
      detail: employee.jobTitle,
      match: [employee.jobTitle, employee.workEmail],
      where: staffAccess ? undefined : eq(employee.status, "active"),
      destination: (id, title) =>
        staffAccess ? "/hr/employees/" + id : "/hr?q=" + encodeURIComponent(title.slice(0, 100)),
    },
    "/inventory": {
      table: product,
      label: "Product",
      title: product.name,
      detail: product.sku,
      match: [product.sku, product.barcode],
    },
    "/pos": {
      table: catalogItem,
      label: sql`case when ${catalogItem.kind}='service' then 'Service' else 'POS item' end`,
      title: catalogItem.name,
      detail: catalogItem.sku,
      match: [catalogItem.sku, catalogItem.barcode],
      where: activeCatalog(orgId, features.business.currency),
      destination: (id) => "/pos/catalog/" + id,
    },
    "/pos/sales": {
      table: posSale,
      label: "Receipt",
      title: posSale.number,
      customerId: posSale.customerId,
      where: siteFilter(desk, "pos.read", posSale.registerId),
    },
    "/orders": {
      table: salesOrder,
      label: "Sales order",
      title: salesOrder.number,
      customerId: salesOrder.customerId,
      detail: salesOrder.status,
    },
    "/expenses": {
      table: expense,
      reference: expense.businessRef,
      label: "Expense",
      title: expense.description,
      detail: expense.category,
      match: [expense.category],
      where: allExpenses ? undefined : eq(expense.submittedBy, user.id),
    },
    "/invoices": {
      table: invoice,
      label: sql`case when ${invoice.kind}='quote' then 'Quote' else 'Invoice' end`,
      title: sql`coalesce(${invoice.number},'Draft ' || ${invoice.kind})`,
      detail: invoice.issueDate,
      customerId: invoice.customerId,
      match: [invoice.issueDate],
    },
    "/payables": {
      table: supplierBill,
      label: "Supplier bill",
      title: supplierBill.number,
      detail: supplierBill.supplierRef,
      match: [supplierBill.supplierRef],
      destination: (id) => "/payables/bills/" + id,
    },
    "/purchasing/orders": {
      table: purchaseOrder,
      label: "Purchase order",
      title: purchaseOrder.number,
      detail: purchaseOrder.status,
    },
    "/purchasing/requests": {
      table: purchaseRequisition,
      label: "Purchase request",
      title: purchaseRequisition.title,
      detail: purchaseRequisition.number,
      match: [purchaseRequisition.number],
    },
    "/files": {
      table: file,
      reference: file.businessRef,
      where: enabled("/files") ? await visibleFiles(desk) : undefined,
      label: "File",
      title: file.name,
      destination: (id) => "/api/files/" + id,
    },
    "/forms": {
      table: form,
      reference: form.businessRef,
      label: "Form",
      title: form.title,
      detail: form.status,
    },
    "/tasks": {
      table: task,
      reference: task.businessRef,
      label: "Task",
      title: task.title,
      detail: task.dueOn,
    },
    "/projects": {
      table: project,
      reference: project.businessRef,
      label: "Project",
      title: project.name,
      detail: project.status,
    },
    "/jobs": {
      table: job,
      label: "Job",
      title: job.title,
      detail: job.number,
      match: [job.number],
    },
    "/production/work-orders": {
      table: workOrder,
      label: "Work order",
      title: workOrder.number,
      detail: workOrder.status,
    },
    "/bookings": {
      table: booking,
      reference: booking.businessRef,
      label: "Booking",
      title: booking.customerName,
      detail: sql`to_char(${booking.startsAt} at time zone ${features.business.timeZone},'YYYY-MM-DD HH24:MI')`,
    },
  }
  const queries = (Object.keys(sources) as SearchSource[]).filter(enabled).map((path) => {
    const {
      table,
      label,
      title,
      detail,
      match = [],
      where,
      customerId,
      reference,
      routeId,
    } = sources[path]
    // A number remains discoverable without CRM. Only join customer names if
    // the viewer can also open Customers; the transaction's own scope still applies.
    const withCustomer = customerId && allowed.includes("/customers")
    const join = withCustomer
      ? sql`left join ${customer} on ${customer.id}=${customerId}
       and ${customer.orgId}=${table.orgId} and ${customer.isCustomer}`
      : sql.empty()
    const subtitle = withCustomer
      ? sql`nullif(concat_ws(' · ',${customer.name},${detail ?? null}::text),'')`
      : reference
        ? sql`nullif(concat_ws(' · ',${reference},${detail ?? null}::text),'')`
        : detail
    const fields = withCustomer ? [title, ...match, customer.name] : [title, ...match]
    if (reference) fields.push(reference)
    // Each branch is independently tenant-scoped and only allowed branches enter
    // the query. Literal comparisons keep % and _ from acting as wildcards.
    const ranks = fields.map(
      (field) => sql`case
     when lower(${field}::text)=lower(${q}) then 0
     else case coalesce(strpos(lower(${field}::text),lower(${q})),0)
     when 0 then 3 when 1 then 1 else 2 end end`,
    )
    return sql`select ${path}::text as source,${routeId ?? table.id}::text as id,${label}::text as label,
     ${title}::text as title,${subtitle ?? null}::text as detail,least(${sql.join(ranks, sql`, `)}) as score
     from ${table} ${join} where ${and(eq(table.orgId, orgId), where)}`
  })
  // Child documents open their existing authorized parent screen, not an invented ID route.
  if (enabled("/forms") && (await can({ response: ["read"] })))
    queries.push(sql`select '/forms'::text as source,${formSubmission.formId}::text || '/responses?q=' || ${formSubmission.businessRef} as id,
    'Submission'::text as label,${formSubmission.businessRef} as title,null::text as detail,0 as score
    from ${formSubmission} where ${formSubmission.orgId}=${orgId} and ${formSubmission.businessRef}=upper(${q})`)
  if (enabled("/purchasing/orders"))
    for (const t of [goodsReceipt, purchaseReturn]) {
      queries.push(sql`select '/purchasing/orders'::text as source,${t.purchaseOrderId}::text as id,
      ${t === goodsReceipt ? "Goods receipt" : "Purchase return"}::text as label,${t.number} as title,null::text as detail,0 as score
      from ${t} where ${t.orgId}=${orgId} and lower(${t.number})=lower(${q})`)
    }
  if (!queries.length) return { items: [], more: false }
  const rows =
    await db.execute<Row>(sql`select source,id,label,title,detail from (${sql.join(queries, sql` union all `)}) hits
 where score < 3 order by score,lower(title),source,id limit ${pageSize + 1} offset ${(page - 1) * pageSize}`)
  const items = rows.slice(0, pageSize).map(({ source, id, label, title, detail }) => ({
    label,
    title,
    detail,
    category: searchSources[source],
    href: sources[source].destination?.(id, title) ?? source + "/" + id,
    download: source === "/files",
  }))
  return { items, more: rows.length > pageSize }
}
