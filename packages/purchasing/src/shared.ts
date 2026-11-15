import "server-only"

import { db } from "@templates/db"
import {
  customer,
  hrDepartment,
  location,
  product,
  purchaseSettings,
  supplierPrice,
  supplierProfile,
} from "@templates/db/schema"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"

import { fieldErrors } from "./definitions"

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Db = Tx | typeof db

export type PurchasingContext = {
  orgId: string
  user: { id: string; name: string; email: string }
}

export class PurchasingError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export const isUuid = (s: string) => z.uuid().safeParse(s).success
export const notFound = () => new PurchasingError("Not found", 404)
export const conflict = (m: string) => new PurchasingError(m, 409)
export const forbidden = (m: string) => new PurchasingError(m, 403)
export const invalid = (fe: Record<string, string>) =>
  new PurchasingError("Please fix the highlighted fields.", 400, fe)

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (!r.success) throw invalid(fieldErrors(r.error))
  return r.data
}

export function pgCode(e: unknown): string | undefined {
  const err = e as { code?: string; cause?: { code?: string } }
  return err?.code ?? err?.cause?.code
}

type Counter = "request" | "order" | "receipt" | "return"

/** The next number for a document. The row lock serializes concurrent callers, so numbers never repeat. */
export async function nextNumber(tx: Tx, orgId: string, kind: Counter) {
  await tx.insert(purchaseSettings).values({ orgId }).onConflictDoNothing()
  const col = {
    request: purchaseSettings.requestNext,
    order: purchaseSettings.orderNext,
    receipt: purchaseSettings.receiptNext,
    return: purchaseSettings.returnNext,
  }[kind]
  const key = {
    request: "requestNext",
    order: "orderNext",
    receipt: "receiptNext",
    return: "returnNext",
  }[kind] as "requestNext"
  const [s] = await tx
    .update(purchaseSettings)
    .set({ [key]: sql`${col} + 1` })
    .where(eq(purchaseSettings.orgId, orgId))
    .returning()
  if (!s) throw new Error("purchase settings missing")
  const prefix = {
    request: s.requestPrefix,
    order: s.orderPrefix,
    receipt: s.receiptPrefix,
    return: s.returnPrefix,
  }[kind]
  const n = {
    request: s.requestNext,
    order: s.orderNext,
    receipt: s.receiptNext,
    return: s.returnNext,
  }[kind]
  return `${prefix}${String(n - 1).padStart(4, "0")}`
}

/** A contact marked as a supplier, with its buying profile (defaults if none saved). */
export async function ownSupplier(
  t: Db,
  orgId: string,
  id: string | null | undefined,
  field = "supplierId",
) {
  if (!id || !isUuid(id)) throw invalid({ [field]: "Choose a supplier" })
  const [row] = await t
    .select({ c: customer, p: supplierProfile })
    .from(customer)
    .leftJoin(supplierProfile, eq(supplierProfile.supplierId, customer.id))
    .where(and(eq(customer.id, id), eq(customer.orgId, orgId)))
  if (!row || !row.c.isSupplier) throw invalid({ [field]: "Choose a supplier from the list" })
  return {
    ...row.c,
    paymentTermsDays: row.p?.paymentTermsDays ?? 30,
    leadTimeDays: row.p?.leadTimeDays ?? 7,
    supplierCurrency: row.p?.currency ?? null,
  }
}

export async function ownProduct(t: Db, orgId: string, id: string, field = "productId") {
  if (!isUuid(id)) throw invalid({ [field]: "Choose a product" })
  const [p] = await t
    .select()
    .from(product)
    .where(and(eq(product.id, id), eq(product.orgId, orgId)))
  if (!p || p.status !== "active") throw invalid({ [field]: "Choose an active product" })
  return p
}

export async function ownLocation(t: Db, orgId: string, id: string, field = "locationId") {
  if (!isUuid(id)) throw invalid({ [field]: "Choose a location" })
  const [l] = await t
    .select()
    .from(location)
    .where(and(eq(location.id, id), eq(location.orgId, orgId)))
  if (!l || l.status !== "active") throw invalid({ [field]: "Choose an active location" })
  return l
}

export async function ownDepartment(t: Db, orgId: string, id: string) {
  const [d] = await t
    .select({ id: hrDepartment.id })
    .from(hrDepartment)
    .where(and(eq(hrDepartment.id, id), eq(hrDepartment.orgId, orgId)))
  if (!d) throw invalid({ departmentId: "Unknown department" })
  return d
}

/** A supplier's list price for a product, if they have one. */
export async function listPrice(t: Db, orgId: string, supplierId: string, productId: string) {
  const [p] = await t
    .select()
    .from(supplierPrice)
    .where(
      and(
        eq(supplierPrice.orgId, orgId),
        eq(supplierPrice.supplierId, supplierId),
        eq(supplierPrice.productId, productId),
      ),
    )
  return p ?? null
}
