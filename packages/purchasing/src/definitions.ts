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

export { CURRENCIES, formatMoney, formatQuantity }

/** Keep in step with the database (packages/db/src/schema/purchasing.ts). */
export const REQUISITION_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "ordered",
  "cancelled",
] as const
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number]

export const PURCHASE_ORDER_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "sent",
  "partially_received",
  "received",
  "closed",
  "cancelled",
] as const
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number]

export const REQUEST_STATUS_LABELS: Record<RequisitionStatus, string> = {
  draft: "Draft",
  submitted: "Waiting for approval",
  approved: "Approved",
  rejected: "Rejected",
  ordered: "Ordered",
  cancelled: "Cancelled",
}

export const ORDER_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  pending_approval: "Waiting for approval",
  approved: "Approved",
  sent: "Sent",
  partially_received: "Partly received",
  received: "Received",
  closed: "Closed",
  cancelled: "Cancelled",
}

/** Orders that can still receive goods. */
export const RECEIVABLE: PurchaseOrderStatus[] = ["approved", "sent", "partially_received"]

// ---------- Field helpers ----------

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullish()
    .transform((v) => v || null)

const required = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Use at most ${max} characters`)

const optionalId = z
  .union([z.uuid(), z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null)

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")
const optionalDay = z
  .union([day, z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null)

const money = (message = "Enter an amount like 12 or 12.50") =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      const n = parseMoney(v === null || v === undefined || v === "" ? "0" : String(v))
      if (n === null) {
        ctx.addIssue({ code: "custom", message })
        return z.NEVER
      }
      return n
    })

const quantity = (opts: { allowZero?: boolean } = {}) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const n = parseQuantity(String(v), opts)
    if (n === null) {
      ctx.addIssue({
        code: "custom",
        message: opts.allowZero ? "Enter 0 or more" : "Enter a quantity like 5 or 2.5",
      })
      return z.NEVER
    }
    return n
  })

const days = z.coerce.number().int("Whole days").min(0).max(365)

// ---------- Suppliers ----------

export const supplierInputSchema = z
  .object({
    name: required(120, "Name the supplier"),
    email: z
      .union([z.email("Enter a valid email"), z.literal(""), z.null()])
      .optional()
      .transform((v) => v || null),
    phone: text(40),
    address: text(500),
    addressBook: addressInput(true),
    paymentTermsDays: days.default(30),
    leadTimeDays: days.default(7),
    currency: z.enum(CURRENCIES),
    taxId: text(60),
    notes: text(2000),
  })
  .transform(withAddress)
export type SupplierInput = z.input<typeof supplierInputSchema>

export const supplierPriceInputSchema = z.object({
  productId: z.uuid("Choose a product"),
  unitCost: money(),
  currency: z.enum(CURRENCIES),
  minQty: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return 0
      const n = parseQuantity(String(v), { allowZero: true })
      if (n === null) {
        ctx.addIssue({ code: "custom", message: "Enter 0 or more" })
        return z.NEVER
      }
      return n
    }),
  leadTimeDays: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return null
      const n = Number(v)
      if (!Number.isInteger(n) || n < 0 || n > 365) {
        ctx.addIssue({ code: "custom", message: "0 to 365 days" })
        return z.NEVER
      }
      return n
    }),
  supplierSku: text(60),
})
export type SupplierPriceInput = z.input<typeof supplierPriceInputSchema>

// ---------- Requests ----------

export const MAX_LINES = 100

const requestLineSchema = z
  .object({
    productId: optionalId,
    description: text(300),
    unit: text(20),
    quantity: quantity(),
    estUnitCost: money(),
    supplierId: optionalId,
  })
  .refine((l) => l.productId || l.description, {
    message: "Choose a product or describe the item",
    path: ["description"],
  })

export const requestInputSchema = z.object({
  title: required(200, "Say what this is for"),
  reason: text(2000),
  departmentId: optionalId,
  neededBy: optionalDay,
  currency: z.enum(CURRENCIES),
  lines: z
    .array(requestLineSchema)
    .min(1, "Add at least one item")
    .max(MAX_LINES, `At most ${MAX_LINES} items`),
})
export type RequestInput = z.input<typeof requestInputSchema>

// ---------- Quotes ----------

export const quoteInputSchema = z.object({
  supplierId: z.uuid("Choose a supplier"),
  reference: text(80),
  validUntil: optionalDay,
  leadTimeDays: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return null
      const n = Number(v)
      if (!Number.isInteger(n) || n < 0 || n > 365) {
        ctx.addIssue({ code: "custom", message: "0 to 365 days" })
        return z.NEVER
      }
      return n
    }),
  notes: text(2000),
  /** Unit price per request line. */
  prices: z
    .array(z.object({ requestLineId: z.uuid(), unitCost: money() }))
    .min(1, "Price at least one item"),
})
export type QuoteInput = z.input<typeof quoteInputSchema>

// ---------- Orders ----------

const orderLineSchema = z
  .object({
    productId: optionalId,
    description: text(300),
    unit: text(20),
    quantity: quantity(),
    unitCost: money(),
  })
  .refine((l) => l.productId || l.description, {
    message: "Choose a product or describe the item",
    path: ["description"],
  })

export const orderInputSchema = z.object({
  supplierId: z.uuid("Choose a supplier"),
  locationId: optionalId,
  orderDate: day,
  expectedOn: optionalDay,
  currency: z.enum(CURRENCIES),
  notes: text(2000),
  lines: z
    .array(orderLineSchema)
    .min(1, "Add at least one item")
    .max(MAX_LINES, `At most ${MAX_LINES} items`),
})
export type OrderInput = z.input<typeof orderInputSchema>

// ---------- Receiving and returns ----------

export const receiptInputSchema = z.object({
  locationId: z.uuid("Choose where it goes"),
  receivedOn: day,
  deliveryNote: text(80),
  note: text(1000),
  idempotencyKey: z.string().min(8).max(100).nullish(),
  lines: z
    .array(
      z.object({
        lineId: z.uuid(),
        accepted: quantity({ allowZero: true }),
        expectedAcceptedMilli: z.int().nonnegative().optional(),
        expectedRejectedMilli: z.int().nonnegative().optional(),
        rejected: quantity({ allowZero: true }).optional().default(0),
        rejectReason: text(300),
      }),
    )
    .min(1, "Enter what arrived"),
})
export type ReceiptInput = z.input<typeof receiptInputSchema>

export const returnInputSchema = z.object({
  reason: required(500, "Say why it's going back"),
  /** Where returned stock leaves from (needed for stocked goods). */
  locationId: optionalId,
  lines: z
    .array(
      z.object({
        lineId: z.uuid(),
        /** Rejected at receiving, never stocked. */
        rejected: quantity({ allowZero: true }).optional().default(0),
        /** Accepted earlier; taken back out of stock. */
        fromStock: quantity({ allowZero: true }).optional().default(0),
      }),
    )
    .min(1, "Choose what goes back"),
})
export type ReturnInput = z.input<typeof returnInputSchema>

// ---------- Math ----------

/** Cost of a quantity in thousandths at a unit price, rounded to the cent. */
export const lineTotal = lineAmount

/** What a line still needs, given what was accepted. */
export const outstanding = (l: { quantityMilli: number; acceptedMilli: number }) =>
  Math.max(0, l.quantityMilli - l.acceptedMilli)

/** Does a request's estimated total call for supplier quotes, under the business's policy? */
export function quotesNeeded(
  policy: { quotes: "never" | "above" | "always"; quotesAboveCents: number },
  estimatedTotalCents: number,
) {
  if (policy.quotes === "always") return true
  if (policy.quotes === "above") return estimatedTotalCents >= policy.quotesAboveCents
  return false
}

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
