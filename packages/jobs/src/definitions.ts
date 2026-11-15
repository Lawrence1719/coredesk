import { CURRENCIES, formatMoney, parseMoney } from "@templates/crm/definitions"
import { formatQuantity, parseQuantity } from "@templates/inventory/definitions"
import { z } from "zod"

export { CURRENCIES, formatMoney, formatQuantity }

/** Keep in step with the database (packages/db/src/schema/jobs.ts). */
export const JOB_STATUSES = [
  "draft",
  "in_progress",
  "awaiting_signoff",
  "completed",
  "cancelled",
] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const STATUS_LABELS: Record<JobStatus, string> = {
  draft: "Not started",
  in_progress: "In progress",
  awaiting_signoff: "Waiting for sign-off",
  completed: "Completed",
  cancelled: "Cancelled",
}

/** Jobs work can still be logged against. */
export const OPEN_JOB: JobStatus[] = ["in_progress", "awaiting_signoff"]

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
const money = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === null || v === undefined || String(v).trim() === "") return 0
    const n = parseMoney(String(v))
    if (n === null) {
      ctx.addIssue({ code: "custom", message: "Enter an amount like 120 or 99.50" })
      return z.NEVER
    }
    return n
  })
const wholeNumber = (max: number) =>
  z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return 0
      const n = Number(v)
      if (!Number.isInteger(n) || n < 0 || n > max) {
        ctx.addIssue({ code: "custom", message: `A whole number up to ${max}` })
        return z.NEVER
      }
      return n
    })

export const jobInputSchema = z.object({
  customerId: z.uuid("Choose a customer"),
  title: z.string().trim().min(1, "Name the job").max(200),
  specs: text(5000),
  pricing: z.enum(["fixed", "cost_plus"]),
  quotedPrice: money,
  markupPercent: wholeNumber(1000),
  currency: z.enum(CURRENCIES),
  estMaterials: money,
  /** Hours, as a decimal. */
  estLabourHours: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return 0
      const n = Number(v)
      if (!Number.isFinite(n) || n < 0 || n > 100000) {
        ctx.addIssue({ code: "custom", message: "Enter hours like 6 or 7.5" })
        return z.NEVER
      }
      return Math.round(n * 60)
    }),
  estOther: money,
  labourRate: money,
  depositPercent: wholeNumber(100),
  dueOn: optionalDay,
  locationId: optionalId,
  assignedTo: optionalId,
})
export type JobInput = z.input<typeof jobInputSchema>

export const labourInputSchema = z.object({
  description: z.string().trim().min(1, "Say what was done").max(300),
  minutes: z.coerce.number().int("Whole minutes").min(1, "At least a minute").max(100000),
  incurredOn: day,
  workerId: optionalId,
  /** Per hour; empty uses the job's rate. */
  rate: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || String(v).trim() === "") return null
      const n = parseMoney(String(v))
      if (n === null) {
        ctx.addIssue({ code: "custom", message: "Enter a rate like 15 or 17.50" })
        return z.NEVER
      }
      return n
    }),
})
export type LabourInput = z.input<typeof labourInputSchema>

export const materialInputSchema = z.object({
  productId: z.uuid("Choose a material"),
  quantity: z.union([z.string(), z.number()]).transform((v, ctx) => {
    const n = parseQuantity(String(v))
    if (n === null) {
      ctx.addIssue({ code: "custom", message: "Enter a quantity like 5 or 2.5" })
      return z.NEVER
    }
    return n
  }),
  incurredOn: day,
})
export type MaterialInput = z.input<typeof materialInputSchema>

export const otherCostInputSchema = z.object({
  description: z.string().trim().min(1, "Say what it was").max(300),
  amount: money.refine((n) => n > 0, "Enter an amount above zero"),
  incurredOn: day,
})
export type OtherCostInput = z.input<typeof otherCostInputSchema>

export const signOffInputSchema = z.object({
  name: z.string().trim().min(1, "Who signed off?").max(120),
  note: text(1000),
})
export type SignOffInput = z.input<typeof signOffInputSchema>

// ---------- Math ----------

export const labourCost = (minutes: number, ratePerHourCents: number) =>
  Math.round((minutes * ratePerHourCents) / 60)
export const costOf = (quantityMilli: number, unitCostCents: number) =>
  Math.round((quantityMilli * unitCostCents) / 1000)

/** What a job is billed: the quoted price, or its actual cost plus the markup. */
export function jobPrice(j: {
  pricing: "fixed" | "cost_plus"
  quotedPriceCents: number
  markupPercent: number
  materialCostCents: number
  labourCostCents: number
  otherCostCents: number
}) {
  if (j.pricing === "fixed") return j.quotedPriceCents
  const cost = j.materialCostCents + j.labourCostCents + j.otherCostCents
  return Math.round((cost * (100 + j.markupPercent)) / 100)
}

/** Estimate against actual, and what's left as margin. */
export function jobCosting(j: {
  pricing: "fixed" | "cost_plus"
  quotedPriceCents: number
  markupPercent: number
  labourRateCents: number
  estMaterialsCents: number
  estLabourMinutes: number
  estOtherCents: number
  materialCostCents: number
  labourMinutes: number
  labourCostCents: number
  otherCostCents: number
}) {
  const estLabour = labourCost(j.estLabourMinutes, j.labourRateCents)
  const estimate = { materials: j.estMaterialsCents, labour: estLabour, other: j.estOtherCents }
  const actual = {
    materials: j.materialCostCents,
    labour: j.labourCostCents,
    other: j.otherCostCents,
  }
  const estTotal = estimate.materials + estimate.labour + estimate.other
  const actTotal = actual.materials + actual.labour + actual.other
  const price = jobPrice(j)
  return {
    estimate: { ...estimate, total: estTotal },
    actual: { ...actual, total: actTotal },
    price,
    margin: price - actTotal,
    marginPercent: price > 0 ? Math.round(((price - actTotal) * 1000) / price) / 10 : 0,
    overEstimate: actTotal > estTotal && estTotal > 0,
  }
}

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
