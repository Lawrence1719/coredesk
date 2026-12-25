import "server-only"

import { audit } from "@templates/audit"
import { db, type TableParams, tableWindow } from "@templates/db"
import {
  customer,
  hrDepartment,
  location,
  product,
  purchaseOrder,
  supplierPrice,
  supplierProfile,
} from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import { and, asc, eq, ilike, inArray, sql } from "drizzle-orm"

import { type SupplierInput, supplierInputSchema, supplierPriceInputSchema } from "./definitions"
import {
  conflict,
  isUuid,
  notFound,
  ownProduct,
  ownSupplier,
  type PurchasingContext,
  parse,
  pgCode,
} from "./shared"

const OPEN_ORDER = ["draft", "pending_approval", "approved", "sent", "partially_received"] as const

/** Contacts marked as suppliers, with their profile and open orders. */
export async function listSuppliers(orgId: string, opts: { table?: TableParams; q?: string } = {}) {
  const pagination = tableWindow(
    opts.table,
    {
      supplier: customer.name,
      terms: sql`coalesce(${supplierProfile.paymentTermsDays}, 30)`,
      lead: sql`coalesce(${supplierProfile.leadTimeDays}, 7)`,
    },
    [customer.businessRef, customer.name, customer.email],
    500,
  )
  const q = opts.q?.trim().slice(0, 100)
  const rows = await db
    .select({ ...pagination.count, c: customer, p: supplierProfile })
    .from(customer)
    .leftJoin(supplierProfile, eq(supplierProfile.supplierId, customer.id))
    .where(
      and(
        pagination.search,
        eq(customer.orgId, orgId),
        eq(customer.isSupplier, true),
        q ? ilike(customer.name, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined,
      ),
    )
    .orderBy(...pagination.order(asc(customer.name), asc(customer.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
  const ids = rows.map((r) => r.c.id)
  const open = ids.length
    ? await db
        .select({
          supplierId: purchaseOrder.supplierId,
          n: sql<number>`count(*)::int`.mapWith(Number),
        })
        .from(purchaseOrder)
        .where(
          and(
            eq(purchaseOrder.orgId, orgId),
            inArray(purchaseOrder.supplierId, ids),
            inArray(purchaseOrder.status, [...OPEN_ORDER]),
          ),
        )
        .groupBy(purchaseOrder.supplierId)
    : []
  return rows.map((r) => ({
    ...(opts.table ? { matching: r.matching } : {}),
    ...r.c,
    paymentTermsDays: r.p?.paymentTermsDays ?? 30,
    leadTimeDays: r.p?.leadTimeDays ?? 7,
    supplierCurrency: r.p?.currency ?? "USD",
    openOrders: open.find((o) => o.supplierId === r.c.id)?.n ?? 0,
  }))
}

/** For pickers. */
export async function supplierOptions(orgId: string) {
  return db
    .select({
      id: customer.id,
      businessRef: customer.businessRef,
      name: customer.name,
      currency: supplierProfile.currency,
    })
    .from(customer)
    .leftJoin(supplierProfile, eq(supplierProfile.supplierId, customer.id))
    .where(and(eq(customer.orgId, orgId), eq(customer.isSupplier, true)))
    .orderBy(asc(customer.name))
}

export async function getSupplier(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({ c: customer, p: supplierProfile })
    .from(customer)
    .leftJoin(supplierProfile, eq(supplierProfile.supplierId, customer.id))
    .where(and(eq(customer.id, id), eq(customer.orgId, orgId)))
  if (!row || !row.c.isSupplier) return null
  const prices = await db
    .select({
      id: supplierPrice.id,
      productId: supplierPrice.productId,
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      unitCostCents: supplierPrice.unitCostCents,
      currency: supplierPrice.currency,
      minQtyMilli: supplierPrice.minQtyMilli,
      leadTimeDays: supplierPrice.leadTimeDays,
      supplierSku: supplierPrice.supplierSku,
    })
    .from(supplierPrice)
    .innerJoin(product, eq(product.id, supplierPrice.productId))
    .where(and(eq(supplierPrice.orgId, orgId), eq(supplierPrice.supplierId, id)))
    .orderBy(asc(product.name))
  return {
    ...row.c,
    profile: {
      paymentTermsDays: row.p?.paymentTermsDays ?? 30,
      leadTimeDays: row.p?.leadTimeDays ?? 7,
      currency: row.p?.currency ?? "USD",
      taxId: row.p?.taxId ?? null,
      notes: row.p?.notes ?? null,
    },
    prices,
  }
}

/** A new contact that you buy from (not a customer unless marked later). */
export async function createSupplier(ctx: PurchasingContext, input: SupplierInput) {
  const v = parse(supplierInputSchema, input)
  const row = await db.transaction(async (tx) => {
    const [c] = await tx
      .insert(customer)
      .values({
        orgId: ctx.orgId,
        kind: "company",
        name: v.name,
        email: v.email,
        phone: v.phone,
        address: v.address,
        addressBook: v.addressBook,
        status: "active",
        isCustomer: false,
        isSupplier: true,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!c) throw new Error("insert failed")
    await tx.insert(supplierProfile).values({
      orgId: ctx.orgId,
      supplierId: c.id,
      paymentTermsDays: v.paymentTermsDays,
      leadTimeDays: v.leadTimeDays,
      currency: v.currency,
      taxId: v.taxId,
      notes: v.notes,
    })
    return c
  })
  await audit(ctx, "supplier.created", `Added supplier ${row.name}`, {
    target: { type: "customer", id: row.id },
  })
  return row
}

export async function updateSupplier(ctx: PurchasingContext, id: string, input: SupplierInput) {
  const before = await ownSupplier(db, ctx.orgId, id, "id")
  const v = parse(supplierInputSchema, input)
  await db.transaction(async (tx) => {
    await tx
      .update(customer)
      .set({
        name: v.name,
        email: v.email,
        phone: v.phone,
        address: v.address,
        addressBook: v.addressBook ?? (v.address === before.address ? undefined : []),
      })
      .where(and(eq(customer.id, id), eq(customer.orgId, ctx.orgId)))
    const profile = {
      paymentTermsDays: v.paymentTermsDays,
      leadTimeDays: v.leadTimeDays,
      currency: v.currency,
      taxId: v.taxId,
      notes: v.notes,
    }
    await tx
      .insert(supplierProfile)
      .values({ orgId: ctx.orgId, supplierId: id, ...profile })
      .onConflictDoUpdate({ target: supplierProfile.supplierId, set: profile })
  })
}

/**
 * Marks an existing contact as a supplier (or not). A company you sell to
 * and buy from stays one record. Turning it off is refused while it has
 * open purchase orders.
 */
export async function setSupplierRole(
  ctx: PurchasingContext,
  customerId: string,
  isSupplier: boolean,
) {
  if (!isUuid(customerId)) throw notFound()
  return db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(customer)
      .where(and(eq(customer.id, customerId), eq(customer.orgId, ctx.orgId)))
      .for("update")
    if (!c) throw notFound()
    if (!isSupplier) {
      const [open] = await tx
        .select({ id: purchaseOrder.id })
        .from(purchaseOrder)
        .where(
          and(
            eq(purchaseOrder.orgId, ctx.orgId),
            eq(purchaseOrder.supplierId, customerId),
            inArray(purchaseOrder.status, [...OPEN_ORDER]),
          ),
        )
        .limit(1)
      if (open) throw conflict("Finish or cancel this supplier's open purchase orders first.")
      if (!c.isCustomer)
        throw conflict("This contact is only a supplier. Mark it as a customer first.")
    }
    await tx.update(customer).set({ isSupplier }).where(eq(customer.id, customerId))
    if (isSupplier)
      await tx
        .insert(supplierProfile)
        .values({ orgId: ctx.orgId, supplierId: customerId })
        .onConflictDoNothing()
  })
}

/** Adds or changes a product on a supplier's price list. */
export async function setSupplierPrice(ctx: PurchasingContext, supplierId: string, input: unknown) {
  await ownSupplier(db, ctx.orgId, supplierId)
  const v = parse(supplierPriceInputSchema, input)
  await ownProduct(db, ctx.orgId, v.productId)
  const values = {
    unitCostCents: v.unitCost,
    currency: v.currency,
    minQtyMilli: v.minQty,
    leadTimeDays: v.leadTimeDays,
    supplierSku: v.supplierSku,
  }
  try {
    const [row] = await db
      .insert(supplierPrice)
      .values({ orgId: ctx.orgId, supplierId, productId: v.productId, ...values })
      .onConflictDoUpdate({
        target: [supplierPrice.supplierId, supplierPrice.productId],
        set: values,
      })
      .returning()
    return row
  } catch (e) {
    if (pgCode(e) === "23503") throw notFound()
    throw e
  }
}

export async function deleteSupplierPrice(ctx: PurchasingContext, id: string) {
  if (!isUuid(id)) throw notFound()
  const rows = await db
    .delete(supplierPrice)
    .where(and(eq(supplierPrice.id, id), eq(supplierPrice.orgId, ctx.orgId)))
    .returning({ id: supplierPrice.id })
  if (!rows.length) throw notFound()
}

/** Every supplier's price for a product, cheapest first. */
export async function pricesForProduct(orgId: string, productId: string) {
  if (!isUuid(productId)) return []
  return db
    .select({
      supplierId: supplierPrice.supplierId,
      supplierName: customer.name,
      unitCostCents: supplierPrice.unitCostCents,
      currency: supplierPrice.currency,
      leadTimeDays: supplierPrice.leadTimeDays,
    })
    .from(supplierPrice)
    .innerJoin(customer, eq(customer.id, supplierPrice.supplierId))
    .where(and(eq(supplierPrice.orgId, orgId), eq(supplierPrice.productId, productId)))
    .orderBy(asc(supplierPrice.unitCostCents))
}

/** Everything the request and order forms choose from. */
export async function purchasingOptions(orgId: string, actor?: { id: string }) {
  const [suppliers, products, locations, departments, prices] = await Promise.all([
    supplierOptions(orgId),
    db
      .select({
        id: product.id,
        sku: product.sku,
        name: product.name,
        unit: product.unit,
        currency: product.currency,
        costCents: product.costCents,
        preferredSupplierId: product.preferredSupplierId,
      })
      .from(product)
      .where(and(eq(product.orgId, orgId), eq(product.status, "active")))
      .orderBy(asc(product.name)),
    db
      .select({ id: location.id, name: location.name })
      .from(location)
      .where(
        and(
          eq(location.orgId, orgId),
          eq(location.status, "active"),
          siteFilter({ orgId, user: actor }, "inventory.move", location.id),
        ),
      )
      .orderBy(asc(location.name)),
    db
      .select({ id: hrDepartment.id, name: hrDepartment.name })
      .from(hrDepartment)
      .where(eq(hrDepartment.orgId, orgId))
      .orderBy(asc(hrDepartment.name)),
    db
      .select({
        supplierId: supplierPrice.supplierId,
        productId: supplierPrice.productId,
        unitCostCents: supplierPrice.unitCostCents,
        currency: supplierPrice.currency,
      })
      .from(supplierPrice)
      .where(eq(supplierPrice.orgId, orgId)),
  ])
  return { suppliers, products, locations, departments, prices }
}
