import "server-only"

import { can } from "@templates/auth/guards"
import { addDays, today } from "@templates/core"
import { crmMembers, getCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { hrDepartment } from "@templates/db/schema"
import { EXPENSE_CATEGORIES } from "@templates/expenses"
import { getProduct, productCategories } from "@templates/inventory"
import { getSettings, invoiceCustomers } from "@templates/invoicing"
import { supplierOptions } from "@templates/purchasing"
import { asc, eq } from "drizzle-orm"
import { recordFields } from "./custom-record"
import { currentFeatures } from "./features"
import { productMedia } from "./product-media"

// Shared initial values for the module pages and Desk. Callers check permission
// before invoking these loaders; never send options for a different module.
type Org = { orgId: string }
export async function customerForm(ctx: Org & { user: { id: string } }, recordId?: string) {
  const [members, custom] = await Promise.all([
    crmMembers(ctx),
    recordFields(ctx.orgId, "customer", recordId),
  ])
  return {
    custom,
    members: members.map(({ id, name }) => ({ id, name })),
    initial: {
      kind: "company" as const,
      name: "",
      email: "",
      phone: "",
      website: "",
      address: "",
      status: "lead" as const,
      ownerId: ctx.user.id,
      tags: "",
    },
  }
}

export async function productForm(ctx: Org, recordId?: string) {
  const [media, categories, f, custom] = await Promise.all([
    productMedia(ctx.orgId, recordId),
    productCategories(ctx),
    currentFeatures(),
    recordFields(ctx.orgId, "product", recordId),
  ])
  const suppliers =
    f.modules.purchasing && (await can({ purchase: ["read"] }))
      ? await supplierOptions(ctx.orgId)
      : undefined
  return {
    id: null,
    categories,
    media,
    custom,
    suppliers,
    initial: {
      sku: "",
      name: "",
      description: "",
      category: "",
      barcode: "",
      unit: "pcs",
      currency: f.business.currency,
      cost: "",
      price: "",
      reorderPoint: "0",
      reorderQty: "0",
      replenishment: "buy",
      preferredSupplierId: "",
    },
  }
}

export async function invoiceForm(ctx: Org, kind: "invoice" | "quote", preset?: unknown) {
  const [settings, customers, f] = await Promise.all([
    getSettings(ctx),
    invoiceCustomers(ctx),
    currentFeatures(),
  ])
  const issue = today(f.business.timeZone)
  return {
    id: null,
    kind,
    customers,
    defaultTaxRate: String(settings.defaultTaxRateBp / 100),
    canDelete: false,
    initial: {
      customerId:
        typeof preset === "string" && customers.some((c) => c.id === preset) ? preset : "",
      issueDate: issue,
      dueOn: addDays(issue, kind === "quote" ? 30 : settings.defaultDueDays),
      currency: settings.defaultCurrency,
      notes: "",
      terms: "",
      lines: [],
    },
  }
}

export async function expenseForm(ctx: Org) {
  const features = await currentFeatures()
  const departments = features.modules.hr
    ? await db
        .select({ id: hrDepartment.id, name: hrDepartment.name })
        .from(hrDepartment)
        .where(eq(hrDepartment.orgId, ctx.orgId))
        .orderBy(asc(hrDepartment.name))
    : []
  return {
    currency: features.business.currency,
    spentOn: today(features.business.timeZone),
    categories: [...EXPENSE_CATEGORIES],
    departments,
  }
}

export async function customerEditForm(ctx: Org & { user: { id: string } }, id: string) {
  const [{ customer: c }, base] = await Promise.all([getCustomer(ctx, id), customerForm(ctx, id)])
  return {
    ...base,
    id: c.id,
    initial: {
      kind: c.kind,
      name: c.name,
      email: c.email ?? "",
      phone: c.phone ?? "",
      website: c.website ?? "",
      address: c.address ?? "",
      addressBook: c.addressBook,
      status: c.status,
      ownerId: c.ownerId ?? "",
      tags: c.tags.join(", "),
    },
  }
}

const qty = (milli: number) => String(milli / 1000)
const money = (cents: number) => (cents / 100).toFixed(2)

export async function productEditForm(ctx: Org & { user: { id: string } }, id: string) {
  const [{ product: p }, base] = await Promise.all([getProduct(ctx, id), productForm(ctx, id)])
  return {
    ...base,
    id: p.id,
    initial: {
      replenishment: p.replenishment,
      preferredSupplierId: base.suppliers ? (p.preferredSupplierId ?? "") : "",
      sku: p.sku,
      name: p.name,
      description: p.description ?? "",
      category: p.category ?? "",
      barcode: p.barcode ?? "",
      unit: p.unit,
      currency: p.currency,
      cost: money(p.costCents),
      price: money(p.priceCents),
      reorderPoint: qty(p.reorderPointMilli),
      reorderQty: qty(p.reorderQtyMilli),
    },
  }
}
