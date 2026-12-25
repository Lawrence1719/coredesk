import "server-only"
import "@/lib/retail"
import { AuthError } from "@templates/auth/guards"
import { db } from "@templates/db"
import { organization, payrollRun } from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import type { PayrollWeek } from "@templates/hr"
import { getInvoice, getPublicInvoice, InvoiceError } from "@templates/invoicing"
import { getOrder, OrderError } from "@templates/orders"
import { getSale, PosError, shiftReport } from "@templates/pos"
import { getOrder as getPurchaseOrder } from "@templates/purchasing"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import {
  type BusinessDocument,
  invoiceDocument,
  payslipDocument,
  purchaseDocument,
  receiptDocument,
  salesDocument,
  shiftDocument,
} from "./documents"
import { requireModulePermission } from "./module-access"

async function identity(orgId: string) {
  const [[org], features] = await Promise.all([
    db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)),
    getFeatures(orgId),
  ])
  return {
    orgName: org?.name ?? "",
    brand: features.documents,
    timeZone: features.business.timeZone,
  }
}

/** Private print pages are outside the Desk layout, so check access here too. */
export async function printRecord(
  kind: string,
  id: string,
  employeeId?: string,
): Promise<BusinessDocument | null> {
  if (!z.uuid().safeParse(id).success) return null
  try {
    switch (kind) {
      case "payslip": {
        if (!employeeId || !z.uuid().safeParse(employeeId).success) return null
        const { orgId } = await requireModulePermission("hr", { hr: ["manage"] })
        const [run] = await db
          .select({ snapshot: payrollRun.snapshot, paidAt: payrollRun.paidAt })
          .from(payrollRun)
          .where(
            and(
              eq(payrollRun.id, id),
              eq(payrollRun.orgId, orgId),
              inArray(payrollRun.status, ["approved", "paid"]),
            ),
          )
        if (!run) return null
        const report = run.snapshot as PayrollWeek
        const person = report.people.find((p) => p.id === employeeId)
        if (!person) return null
        const { brand, orgName } = await identity(orgId)
        return payslipDocument(report, person, run.paidAt, {
          ...brand,
          name: brand.name || orgName,
          footer: "",
        })
      }
      case "invoice": {
        const ctx = await requireModulePermission("invoicing", { invoice: ["read"] })
        const [data, { brand, orgName }] = await Promise.all([
          getInvoice(ctx, id),
          identity(ctx.orgId),
        ])
        return invoiceDocument({ ...data, orgName }, brand)
      }
      case "purchase": {
        const { orgId } = await requireModulePermission("purchasing", { purchase: ["read"] })
        const [po, { brand, orgName }] = await Promise.all([
          getPurchaseOrder(orgId, id),
          identity(orgId),
        ])
        return po ? purchaseDocument(po, { ...brand, name: brand.name || orgName }) : null
      }
      case "order": {
        const ctx = await requireModulePermission("orders", { order: ["read"] })
        const [data, { brand, orgName }] = await Promise.all([
          getOrder(ctx, id),
          identity(ctx.orgId),
        ])
        return salesDocument(data, { ...brand, name: brand.name || orgName })
      }
      case "receipt": {
        const ctx = await requireModulePermission("pos", { pos: ["read"] })
        const [data, features] = await Promise.all([getSale(ctx, id), getFeatures(ctx.orgId)])
        return receiptDocument(data, features.documents)
      }
      case "shift": {
        const ctx = await requireModulePermission("pos", { pos: ["read"] })
        const [report, { brand, orgName, timeZone }] = await Promise.all([
          shiftReport(ctx, id),
          identity(ctx.orgId),
        ])
        return shiftDocument(report, { ...brand, name: brand.name || orgName }, timeZone)
      }
      default:
        return null
    }
  } catch (error) {
    if (
      error instanceof AuthError ||
      ((error instanceof InvoiceError ||
        error instanceof OrderError ||
        error instanceof PosError) &&
        [403, 404].includes(error.status))
    )
      return null
    throw error
  }
}

/** Never use the viewer's active business or a record ID for a shared link. */
export async function sharedInvoice(token: string) {
  const data = await getPublicInvoice(token)
  if (!data) return null
  return invoiceDocument(data, (await getFeatures(data.invoice.orgId)).documents)
}
