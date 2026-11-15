import "server-only"

import { db } from "@templates/db"
import { customer, payableSettings, supplierProfile } from "@templates/db/schema"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"

import { fieldErrors } from "./definitions"

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Db = Tx | typeof db

export type PayablesContext = { orgId: string; user: { id: string; name: string; email: string } }

export class PayablesError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export const isUuid = (s: string) => z.uuid().safeParse(s).success
export const notFound = () => new PayablesError("Not found", 404)
export const conflict = (m: string) => new PayablesError(m, 409)
export const invalid = (fe: Record<string, string>) =>
  new PayablesError("Please fix the highlighted fields.", 400, fe)

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (!r.success) throw invalid(fieldErrors(r.error))
  return r.data
}

export function pgCode(e: unknown): string | undefined {
  const err = e as { code?: string; cause?: { code?: string; constraint_name?: string } }
  return err?.code ?? err?.cause?.code
}

/** The next number for a document, from a row-locked counter: never repeated. */
export async function nextNumber(tx: Tx, orgId: string, kind: "bill" | "payment" | "credit") {
  await tx.insert(payableSettings).values({ orgId }).onConflictDoNothing()
  const col = {
    bill: payableSettings.billNext,
    payment: payableSettings.paymentNext,
    credit: payableSettings.creditNext,
  }[kind]
  const key = { bill: "billNext", payment: "paymentNext", credit: "creditNext" }[kind] as "billNext"
  const [s] = await tx
    .update(payableSettings)
    .set({ [key]: sql`${col} + 1` })
    .where(eq(payableSettings.orgId, orgId))
    .returning()
  if (!s) throw new Error("payable settings missing")
  const prefix = { bill: s.billPrefix, payment: s.paymentPrefix, credit: s.creditPrefix }[kind]
  const n = { bill: s.billNext, payment: s.paymentNext, credit: s.creditNext }[kind]
  return `${prefix}${String(n - 1).padStart(4, "0")}`
}

/** A contact marked as a supplier, with its payment terms (or null when it has none saved). */
export async function ownSupplier(t: Db, orgId: string, id: string, field = "supplierId") {
  if (!isUuid(id)) throw invalid({ [field]: "Choose a supplier" })
  const [row] = await t
    .select({ c: customer, terms: supplierProfile.paymentTermsDays })
    .from(customer)
    .leftJoin(supplierProfile, eq(supplierProfile.supplierId, customer.id))
    .where(and(eq(customer.id, id), eq(customer.orgId, orgId)))
  if (!row || !row.c.isSupplier) throw invalid({ [field]: "Choose a supplier from the list" })
  return { ...row.c, paymentTermsDays: row.terms }
}
