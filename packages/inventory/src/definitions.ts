/**
 * Inventory constants, quantity helpers and validation. Safe to import in the browser.
 */
import { catalogInputSchema } from "@templates/catalog/definitions"
import {
  CURRENCIES,
  formatMoney,
  formatStockQuantity as formatQuantity,
  lineAmount,
  parseMoney,
  parseStockQuantity as parseQuantity,
} from "@templates/core"
import { addressInput, withAddress } from "@templates/db/address"
import { z } from "zod"

export { CURRENCIES, formatMoney, formatQuantity, parseQuantity }

export const MOVEMENT_KINDS = ["receive", "issue", "transfer_out", "transfer_in", "count"] as const
export type MovementKind = (typeof MOVEMENT_KINDS)[number]

export const KIND_LABELS: Record<MovementKind, string> = {
  receive: "Received",
  issue: "Issued",
  transfer_out: "Transferred out",
  transfer_in: "Transferred in",
  count: "Counted",
}

export const REPLENISHMENT = ["buy", "make_to_stock", "make_to_order"] as const
export type Replenishment = (typeof REPLENISHMENT)[number]
export const REPLENISHMENT_LABELS: Record<Replenishment, string> = {
  buy: "Buy it",
  make_to_stock: "Make it ahead (into stock)",
  make_to_order: "Make it when ordered",
}

export const ISSUE_REASONS = ["sold", "used", "damaged", "expired", "returned", "other"] as const
export type IssueReason = (typeof ISSUE_REASONS)[number]
export const REASON_LABELS: Record<IssueReason, string> = {
  sold: "Sold",
  used: "Used internally",
  damaged: "Damaged",
  expired: "Expired",
  returned: "Returned to supplier",
  other: "Other",
}

/** Value of a quantity at a unit cost, rounded to the cent. */
export const stockValue = lineAmount

export type StockStatus = "out" | "low" | "ok"
export function stockStatus(onHandMilli: number, reorderPointMilli: number): StockStatus {
  if (onHandMilli <= 0) return "out"
  if (reorderPointMilli > 0 && onHandMilli <= reorderPointMilli) return "low"
  return "ok"
}

/** How much to order: the reorder quantity, or at least enough to get back above the point. */
export function suggestedOrder(
  onHandMilli: number,
  reorderPointMilli: number,
  reorderQtyMilli: number,
) {
  return Math.max(reorderQtyMilli, reorderPointMilli - onHandMilli + 1000, 0)
}

// ---------- Inputs ----------

const text = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .pipe(z.string().max(max, `Keep it under ${max} characters`))
    .transform((v) => v || null)

const required = (max: number, message: string) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .pipe(z.string().min(1, message).max(max, `Keep it under ${max} characters`))

const qty = (message: string, opts: { allowZero?: boolean; fallback?: string } = {}) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      const raw = v === null || v === undefined || v === "" ? (opts.fallback ?? "") : String(v)
      const n = parseQuantity(raw, opts)
      if (n === null) {
        ctx.addIssue({ code: "custom", message })
        return z.NEVER
      }
      return n
    })

const money = (fallback = "0") =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      const n = parseMoney(v === null || v === undefined || v === "" ? fallback : String(v))
      if (n === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 12 or 12.50" })
        return z.NEVER
      }
      return n
    })

const id = (message: string) => z.uuid(message)

export const productInputSchema = catalogInputSchema.extend({
  cost: money(),
  reorderPoint: qty("Enter a quantity like 10", { allowZero: true, fallback: "0" }),
  reorderQty: qty("Enter a quantity like 50", { allowZero: true, fallback: "0" }),
  /** Left out: unchanged. */
  replenishment: z.enum(REPLENISHMENT).optional(),
  /** A contact marked as a supplier. Left out: unchanged; empty clears it. */
  preferredSupplierId: z
    .union([z.uuid(), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
})
export type ProductInput = z.input<typeof productInputSchema>

export const locationInputSchema = z
  .object({
    name: required(80, "Give the location a name"),
    address: text(500),
    addressBook: addressInput(),
  })
  .transform(withAddress)
export type LocationInput = z.input<typeof locationInputSchema>

const reference = text(100)
const note = text(500)

export const receiveInputSchema = z.object({
  locationId: id("Choose a location"),
  quantity: qty("Enter how many, more than zero"),
  unitCost: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      if (v === null || v === undefined || v === "") return null
      const n = parseMoney(String(v))
      if (n === null) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 12 or 12.50" })
        return z.NEVER
      }
      return n
    }),
  reference,
  note,
})
export type ReceiveInput = z.input<typeof receiveInputSchema>

export const issueInputSchema = z.object({
  locationId: id("Choose a location"),
  quantity: qty("Enter how many, more than zero"),
  reason: z.enum(ISSUE_REASONS, "Choose a reason"),
  reference,
  note,
})
export type IssueInput = z.input<typeof issueInputSchema>

export const transferInputSchema = z
  .object({
    fromLocationId: id("Choose where it's coming from"),
    toLocationId: id("Choose where it's going"),
    quantity: qty("Enter how many, more than zero"),
    note,
  })
  .refine((v) => v.fromLocationId !== v.toLocationId, {
    path: ["toLocationId"],
    message: "Pick a different location",
  })
export type TransferInput = z.input<typeof transferInputSchema>

export const countInputSchema = z.object({
  // A physical count replaces a balance. Interactive callers send the snapshot they counted against.
  expectedVersion: z.int().nonnegative().optional(),
  locationId: id("Choose a location"),
  counted: qty("Enter the quantity you counted (0 or more)", { allowZero: true }),
  note,
})
export type CountInput = z.input<typeof countInputSchema>

export const productFilterSchema = z.object({
  sort: z.string().max(40).optional().catch(undefined),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .catch(undefined)
    .transform((v) => v || undefined),
  category: z.string().trim().max(60).optional().catch(undefined),
  stock: z.enum(["low", "out"]).optional().catch(undefined),
  status: z.enum(["active", "archived"]).catch("active").default("active"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
})
export type ProductFilter = z.input<typeof productFilterSchema>

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))

export const movementFilterSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  sort: z.string().max(40).optional().catch(undefined),
  product: z.uuid().optional().catch(undefined),
  location: z.uuid().optional().catch(undefined),
  kind: z.enum(MOVEMENT_KINDS).optional().catch(undefined),
  from: z.string().refine(isDay).optional().catch(undefined),
  to: z.string().refine(isDay).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
})
export type MovementFilter = z.input<typeof movementFilterSchema>

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
