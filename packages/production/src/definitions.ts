import {
  formatMoney,
  formatStockQuantity as formatQuantity,
  lineAmount,
  parseStockQuantity as parseQuantity,
} from "@templates/core"
import { z } from "zod"

export { formatMoney, formatQuantity }

/** Keep in step with the database (packages/db/src/schema/production.ts). */
export const WORK_ORDER_STATUSES = [
  "draft",
  "released",
  "in_progress",
  "completed",
  "cancelled",
] as const
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number]

export const STATUS_LABELS: Record<WorkOrderStatus, string> = {
  draft: "Draft",
  released: "Released",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
}

export const SOURCE_LABELS = {
  manual: "Planned by hand",
  low_stock: "Low stock",
  sales_order: "Customer order",
  planning: "Material planning",
} as const

/** Work orders still to be made. */
export const OPEN: WorkOrderStatus[] = ["draft", "released", "in_progress"]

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

const money = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === null || v === undefined || String(v).trim() === "") return 0
    const m = /^(\d{1,11})(?:\.(\d{1,2}))?$/.exec(String(v).replace(/[\s,]/g, ""))
    if (!m) {
      ctx.addIssue({ code: "custom", message: "Enter an amount like 12 or 12.50" })
      return z.NEVER
    }
    return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
  })

const optionalDay = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"), z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null)

export const bomInputSchema = z.object({
  /** How much one batch makes. */
  outputQty: quantity(),
  notes: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
  components: z
    .array(
      z.object({
        componentId: z.uuid("Choose a material"),
        quantity: quantity(),
        scrapPercent: z.coerce.number().int("Whole percent").min(0).max(100).default(0),
      }),
    )
    .min(1, "Add at least one material")
    .max(100),
  operations: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Name the step").max(120),
        minutes: z.coerce.number().int("Whole minutes").min(0).max(100000),
        labourRate: money,
      }),
    )
    .max(50)
    .default([]),
})
export type BomInput = z.input<typeof bomInputSchema>

export const workOrderInputSchema = z.object({
  productId: z.uuid("Choose a product"),
  quantity: quantity(),
  locationId: z.uuid("Choose where it's made"),
  dueOn: optionalDay,
  notes: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
})
export type WorkOrderInput = z.input<typeof workOrderInputSchema>

export const issueInputSchema = z.object({
  items: z
    .array(
      z.object({
        materialId: z.uuid(),
        expectedRevision: z.int().nonnegative().optional(),
        expectedIssuedMilli: z.number().int().nonnegative().optional(),
        quantity: quantity({ allowZero: true }),
      }),
    )
    .min(1, "Choose what to issue"),
})
export type IssueInput = z.input<typeof issueInputSchema>

export const completionInputSchema = z.object({
  expectedEffort: z.int().positive().nullable().optional(),
  quantity: quantity({ allowZero: true }),
  scrap: quantity({ allowZero: true }).optional().default(0),
  /** Actual labour; empty uses the recipe's time for this quantity. */
  labourMinutes: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return null
      const n = Number(v)
      if (!Number.isInteger(n) || n < 0 || n > 1_000_000) {
        ctx.addIssue({ code: "custom", message: "Whole minutes" })
        return z.NEVER
      }
      return n
    }),
  idempotencyKey: z.string().min(8).max(100).nullish(),
})
export type CompletionInput = z.input<typeof completionInputSchema>

// ---------- Math ----------

/** A component's need for `quantityMilli` of output from a batch recipe, scrap included. */
export function componentNeed(
  c: { quantityMilli: number; scrapPercent: number },
  outputQtyMilli: number,
  quantityMilli: number,
) {
  return ceilRatio(
    BigInt(c.quantityMilli) * BigInt(quantityMilli) * BigInt(100 + c.scrapPercent),
    BigInt(outputQtyMilli) * 100n,
  )
}

function ceilRatio(n: bigint, d: bigint) {
  const result = Number((n + d - 1n) / d)
  if (!Number.isSafeInteger(result)) throw new RangeError("Material quantity is too large")
  return result
}

// Round the cumulative requirement once, not once per reported batch.
export function materialTarget(requiredMilli: number, outputMilli: number, plannedMilli: number) {
  return ceilRatio(BigInt(requiredMilli) * BigInt(outputMilli), BigInt(plannedMilli))
}

/** Cost of a quantity in thousandths at a unit cost, to the cent. */
export const costOf = lineAmount

/** Labour cost of some minutes at an hourly rate. */
export const labourCost = (minutes: number, ratePerHourCents: number) =>
  Math.round((minutes * ratePerHourCents) / 60)

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
