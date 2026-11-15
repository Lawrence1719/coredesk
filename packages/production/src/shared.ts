import "server-only"

import { db } from "@templates/db"
import { location, product, productionSettings } from "@templates/db/schema"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"

import { fieldErrors } from "./definitions"

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type Db = Tx | typeof db

export type ProductionContext = { orgId: string; user: { id: string; name: string; email: string } }

export class ProductionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export const isUuid = (s: string) => z.uuid().safeParse(s).success
export const notFound = () => new ProductionError("Not found", 404)
export const conflict = (m: string) => new ProductionError(m, 409)
export const invalid = (fe: Record<string, string>) =>
  new ProductionError("Please fix the highlighted fields.", 400, fe)

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (!r.success) throw invalid(fieldErrors(r.error))
  return r.data
}

export async function nextNumber(tx: Tx, orgId: string) {
  await tx.insert(productionSettings).values({ orgId }).onConflictDoNothing()
  const [s] = await tx
    .update(productionSettings)
    .set({ workOrderNext: sql`${productionSettings.workOrderNext} + 1` })
    .where(eq(productionSettings.orgId, orgId))
    .returning()
  if (!s) throw new Error("production settings missing")
  return `${s.workOrderPrefix}${String(s.workOrderNext - 1).padStart(4, "0")}`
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
