import { CURRENCIES, formatMoney, parseMoney } from "@templates/crm/definitions"
import { formatQuantity, parseQuantity } from "@templates/inventory/definitions"
import { z } from "zod"

export { CURRENCIES, formatMoney, formatQuantity }

/** Keep in step with the database (packages/db/src/schema/payables.ts). */
export const BILL_STATUSES = [
  "draft",
  "on_hold",
  "pending_approval",
  "approved",
  "partially_paid",
  "paid",
  "void",
] as const
export type BillStatus = (typeof BILL_STATUSES)[number]

export const BILL_STATUS_LABELS: Record<BillStatus, string> = {
  draft: "Draft",
  on_hold: "On hold",
  pending_approval: "Waiting for approval",
  approved: "To pay",
  partially_paid: "Part paid",
  paid: "Paid",
  void: "Void",
}

/** Bills that can still be paid or credited. */
export const PAYABLE: BillStatus[] = ["approved", "partially_paid"]
/** Bills that still count as owed (for aging). */
export const OWED: BillStatus[] = ["approved", "partially_paid"]

export const PAYMENT_METHODS = ["bank_transfer", "cash", "check", "card", "other"] as const
export const METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  bank_transfer: "Bank transfer",
  cash: "Cash",
  check: "Check",
  card: "Card",
  other: "Other",
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullish()
    .transform((v) => v || null)
const optionalId = z
  .union([z.uuid(), z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")
const optionalDay = z
  .union([day, z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null)
const money = (opts: { positive?: boolean } = {}) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((v, ctx) => {
      const n = parseMoney(v === null || v === undefined || v === "" ? "0" : String(v))
      if (n === null || (opts.positive && n <= 0)) {
        ctx.addIssue({
          code: "custom",
          message: opts.positive
            ? "Enter an amount above zero"
            : "Enter an amount like 12 or 12.50",
        })
        return z.NEVER
      }
      return n
    })
const quantity = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const n = parseQuantity(String(v))
  if (n === null) {
    ctx.addIssue({ code: "custom", message: "Enter a quantity like 5 or 2.5" })
    return z.NEVER
  }
  return n
})

export const MAX_LINES = 100

export const billInputSchema = z.object({
  supplierId: z.uuid("Choose a supplier"),
  supplierRef: z.string().trim().min(1, "Enter their invoice number").max(80),
  purchaseOrderId: optionalId,
  billDate: day,
  /** Empty: bill date plus the supplier's payment terms. */
  dueDate: optionalDay,
  currency: z.enum(CURRENCIES),
  tax: money(),
  notes: text(2000),
  lines: z
    .array(
      z
        .object({
          purchaseOrderLineId: optionalId,
          productId: optionalId,
          description: text(300),
          quantity,
          unitCost: money(),
        })
        .refine((l) => l.purchaseOrderLineId || l.productId || l.description, {
          message: "Describe the item",
          path: ["description"],
        }),
    )
    .min(1, "Add at least one line")
    .max(MAX_LINES, `At most ${MAX_LINES} lines`),
})
export type BillInput = z.input<typeof billInputSchema>

export const paymentInputSchema = z.object({
  amount: money({ positive: true }),
  paidOn: day,
  method: z.enum(PAYMENT_METHODS),
  reference: text(80),
  idempotencyKey: z.string().min(8).max(100).nullish(),
})
export type PaymentInput = z.input<typeof paymentInputSchema>

export const creditInputSchema = z.object({
  supplierId: z.uuid("Choose a supplier"),
  /** A return to the supplier this credit is for. */
  returnId: optionalId,
  /** Empty with a return: the return's value. */
  amount: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return null
      const n = parseMoney(String(v))
      if (n === null || n <= 0) {
        ctx.addIssue({ code: "custom", message: "Enter an amount above zero" })
        return z.NEVER
      }
      return n
    }),
  currency: z.enum(CURRENCIES),
  reason: z.string().trim().min(1, "Say what it's for").max(500),
  supplierRef: text(80),
  creditedOn: day,
})
export type CreditInput = z.input<typeof creditInputSchema>

// ---------- Math ----------

export const lineTotal = (quantityMilli: number, unitCostCents: number) =>
  Math.round((quantityMilli * unitCostCents) / 1000)

export const due = (b: { totalCents: number; paidCents: number; creditedCents: number }) =>
  Math.max(0, b.totalCents - b.paidCents - b.creditedCents)

export function addDays(dayIso: string, n: number) {
  const d = new Date(`${dayIso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Where a bill's balance sits by how late it is. */
export function agingBucket(dueDate: string, today: string) {
  const late = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000,
  )
  if (late <= 0) return "current" as const
  if (late <= 30) return "1-30" as const
  if (late <= 60) return "31-60" as const
  if (late <= 90) return "61-90" as const
  return "90+" as const
}
export const AGING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const
export const AGING_LABELS: Record<(typeof AGING_BUCKETS)[number], string> = {
  current: "Not due yet",
  "1-30": "1–30 days late",
  "31-60": "31–60 days late",
  "61-90": "61–90 days late",
  "90+": "Over 90 days late",
}

export type MatchLine = {
  description: string
  unit: string
  purchaseOrderLineId: string | null
  quantityMilli: number
  unitCostCents: number
}
export type MatchOrderLine = {
  id: string
  quantityMilli: number
  unitCostCents: number
  acceptedMilli: number
  returnedStockMilli: number
}

/**
 * Checks a bill against its purchase order. Two-way: billed quantities
 * within what was ordered, prices within the order's. Three-way: billed
 * quantities within what actually arrived (accepted, less returned).
 * `billedBefore` is what other live bills already billed per order line.
 * Returns plain-language issues; none means it matches.
 */
export function matchBill(
  lines: MatchLine[],
  orderLines: Map<string, MatchOrderLine>,
  billedBefore: Map<string, number>,
  opts: {
    matching: "none" | "two_way" | "three_way"
    priceTolerancePercent: number
    qtyTolerancePercent: number
  },
  hasOrder: boolean,
) {
  if (opts.matching === "none" || !hasOrder) return []
  const issues: string[] = []
  const billedNow = new Map<string, number>()
  for (const l of lines) {
    if (!l.purchaseOrderLineId) {
      issues.push(`${l.description} isn't on the purchase order.`)
      continue
    }
    const o = orderLines.get(l.purchaseOrderLineId)
    if (!o) {
      issues.push(`${l.description} isn't on the purchase order.`)
      continue
    }
    billedNow.set(o.id, (billedNow.get(o.id) ?? 0) + l.quantityMilli)
    const tolerance = (o.unitCostCents * opts.priceTolerancePercent) / 100
    if (Math.abs(l.unitCostCents - o.unitCostCents) > tolerance)
      issues.push(
        `${l.description}: billed at ${(l.unitCostCents / 100).toFixed(2)}, ordered at ${(o.unitCostCents / 100).toFixed(2)}.`,
      )
  }
  for (const [id, qty] of billedNow) {
    const o = orderLines.get(id)
    if (!o) continue
    const l = lines.find((x) => x.purchaseOrderLineId === id)
    const billable =
      opts.matching === "three_way" ? o.acceptedMilli - o.returnedStockMilli : o.quantityMilli
    const limit = Math.floor((billable * (100 + opts.qtyTolerancePercent)) / 100)
    const before = billedBefore.get(id) ?? 0
    if (before + qty > limit) {
      const left = Math.max(0, billable - before)
      issues.push(
        opts.matching === "three_way"
          ? `${l?.description ?? "An item"}: billing ${formatQuantity(qty, l?.unit)} but only ${formatQuantity(left, l?.unit)} received and not yet billed.`
          : `${l?.description ?? "An item"}: billing ${formatQuantity(qty, l?.unit)} but only ${formatQuantity(left, l?.unit)} ordered and not yet billed.`,
      )
    }
  }
  return issues
}

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
