/**
 * Invoicing constants, money math and validation. Safe to import in the browser:
 * the editor shows totals with the exact functions the server stores.
 */
import {
  addDays,
  CURRENCIES,
  centsToInput,
  computeTotals,
  formatMoney,
  formatPercent,
  formatQuantity,
  isDay,
  type LineValues,
  lineAmount,
  lineTax,
  parsePercent,
  parseQuantity,
  parseSignedMoney,
  today,
} from "@templates/core"
import { z } from "zod"

export {
  addDays,
  CURRENCIES,
  centsToInput,
  computeTotals,
  formatMoney,
  formatPercent,
  formatQuantity,
  isDay,
  type LineValues,
  lineAmount,
  lineTax,
  parsePercent,
  parseQuantity,
  parseSignedMoney,
  today,
}

export const INVOICE_KINDS = ["quote", "invoice"] as const
export const INVOICE_STATUSES = ["draft", "sent", "accepted", "declined", "void"] as const
export const PAYMENT_METHODS = ["cash", "bank_transfer", "card", "check", "other"] as const

export type InvoiceKind = (typeof INVOICE_KINDS)[number]
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const MAX_LINES = 100

export const KIND_LABELS: Record<InvoiceKind, string> = { quote: "Quote", invoice: "Invoice" }
export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  card: "Card",
  check: "Check",
  other: "Other",
}

/** What a person sees: the stored status combined with the money and the date. */
export type InvoiceState =
  | "draft"
  | "open"
  | "partial"
  | "overdue"
  | "paid"
  | "void"
  | "sent"
  | "accepted"
  | "declined"
  | "expired"

export const STATE_LABELS: Record<InvoiceState, string> = {
  draft: "Draft",
  open: "Open",
  partial: "Partly paid",
  overdue: "Overdue",
  paid: "Paid",
  void: "Void",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
}

export const INVOICE_FILTER_STATES = ["draft", "unpaid", "open", "overdue", "paid", "void"] as const
export const QUOTE_FILTER_STATES = ["draft", "sent", "accepted", "declined", "void"] as const

export function invoiceState(
  inv: {
    kind: InvoiceKind
    status: InvoiceStatus
    dueOn: string | null
    totalCents: number
    amountPaidCents: number
  },
  todayStr: string,
): InvoiceState {
  if (inv.status === "draft" || inv.status === "void") return inv.status
  if (inv.kind === "quote") {
    if (inv.status === "sent" && inv.dueOn && inv.dueOn < todayStr) return "expired"
    return inv.status === "accepted" || inv.status === "declined" ? inv.status : "sent"
  }
  if (inv.amountPaidCents >= inv.totalCents) return "paid"
  if (inv.dueOn && inv.dueOn < todayStr) return "overdue"
  return inv.amountPaidCents > 0 ? "partial" : "open"
}

// ---------- Inputs ----------

const text = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .pipe(z.string().max(max, `Keep it under ${max} characters`))
    .transform((v) => v || null)

const day = (message = "Pick a date") =>
  z
    .string()
    .nullish()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || isDay(v), message)

const parsed = (parse: (s: string) => number | null, message: string, fallback = "") =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      const n = parse(v === null || v === undefined || v === "" ? fallback : String(v))
      if (n === null) {
        ctx.addIssue({ code: "custom", message })
        return z.NEVER
      }
      return n
    })

export const lineInputSchema = z.object({
  description: z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim())
    .pipe(z.string().min(1, "Describe the item").max(500, "Keep it under 500 characters")),
  quantity: parsed(parseQuantity, "Enter a quantity like 1 or 2.5", "1"),
  unitPrice: parsed(parseSignedMoney, "Enter a price like 120 or 99.50"),
  taxRate: parsed(parsePercent, "Enter a rate from 0 to 100", "0"),
})
export type LineInput = z.input<typeof lineInputSchema>

export const invoiceInputSchema = z
  .object({
    customerId: z.uuid("Choose a customer"),
    issueDate: day().refine((v) => v !== null, "Pick a date"),
    dueOn: day(),
    currency: z.enum(CURRENCIES, "Choose a currency"),
    notes: text(2000),
    terms: text(2000),
    lines: z
      .array(lineInputSchema)
      .min(1, "Add at least one line")
      .max(MAX_LINES, `At most ${MAX_LINES} lines`),
  })
  .refine((v) => !v.dueOn || !v.issueDate || v.dueOn >= v.issueDate, {
    path: ["dueOn"],
    message: "Can't be before the issue date",
    // Check the dates even while a line has an error, so every problem shows at once.
    when: ({ value }) => {
      const v = value as { issueDate?: unknown; dueOn?: unknown }
      return typeof v.issueDate === "string" && typeof v.dueOn === "string"
    },
  })
  .refine(
    (v) =>
      computeTotals(
        v.lines.map((l) => ({
          quantityMilli: l.quantity,
          unitPriceCents: l.unitPrice,
          taxRateBp: l.taxRate,
        })),
      ).totalCents >= 0,
    { path: ["lines"], message: "Discounts can't make the total negative" },
  )
export type InvoiceInput = z.input<typeof invoiceInputSchema>

export const paymentInputSchema = z.object({
  /** The form owns one payment UUID across retries. API callers may omit it. */
  paymentId: z.uuid().toLowerCase().optional(),
  expectedBalanceCents: z.int().nonnegative().optional(),
  amount: parsed((s) => {
    const n = parseSignedMoney(s)
    return n !== null && n > 0 ? n : null
  }, "Enter an amount more than zero"),
  paidOn: day().refine((v) => v !== null, "Pick a date"),
  method: z.enum(PAYMENT_METHODS, "Choose how it was paid"),
  reference: text(100),
  note: text(500),
})
export type PaymentInput = z.input<typeof paymentInputSchema>

const prefix = z
  .string()
  .trim()
  .max(12, "Keep it under 12 characters")
  .regex(/^[A-Za-z0-9/_-]*$/, "Letters, numbers, - / and _ only")

export const settingsInputSchema = z.object({
  invoicePrefix: prefix,
  quotePrefix: prefix,
  nextInvoiceNumber: z.coerce.number("Enter a number").int().min(1).max(99_999_999),
  nextQuoteNumber: z.coerce.number("Enter a number").int().min(1).max(99_999_999),
  defaultDueDays: z.coerce
    .number("Enter a number")
    .int()
    .min(0, "0 or more")
    .max(365, "At most 365"),
  defaultTaxRate: parsed(parsePercent, "Enter a rate from 0 to 100", "0"),
  defaultCurrency: z.enum(CURRENCIES, "Choose a currency"),
  businessName: text(120),
  businessDetails: text(1000),
  paymentInstructions: text(1000),
  footer: text(500),
})
export type SettingsInput = z.input<typeof settingsInputSchema>

export const invoiceFilterSchema = z.object({
  sort: z.string().max(40).optional().catch(undefined),
  kind: z.enum(INVOICE_KINDS).catch("invoice").default("invoice"),
  state: z
    .enum([...new Set([...INVOICE_FILTER_STATES, ...QUOTE_FILTER_STATES])] as [string, ...string[]])
    .optional()
    .catch(undefined),
  customer: z.uuid().optional().catch(undefined),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .catch(undefined)
    .transform((v) => v || undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
})
export type InvoiceFilter = z.input<typeof invoiceFilterSchema>

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}

export const formatNumber = (prefix: string, n: number) => `${prefix}${String(n).padStart(4, "0")}`
