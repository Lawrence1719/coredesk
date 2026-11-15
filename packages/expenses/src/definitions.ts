import { CURRENCIES, formatMoney, parseMoney } from "@templates/crm/definitions"
import { z } from "zod"

export { CURRENCIES, formatMoney }

export const EXPENSE_STATUSES = ["submitted", "approved", "rejected", "cancelled"] as const
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number]
export const EXPENSE_PAID_VIA = ["cash", "card", "bank", "other"] as const

export const STATUS_LABELS: Record<ExpenseStatus, string> = {
  submitted: "Waiting for approval",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
}

export const PAID_VIA_LABELS: Record<(typeof EXPENSE_PAID_VIA)[number], string> = {
  cash: "Cash",
  card: "Card",
  bank: "Bank transfer",
  other: "Other",
}

/** Suggestions; any short word works, and approval rules can target one. */
export const EXPENSE_CATEGORIES = [
  "rent",
  "utilities",
  "supplies",
  "equipment",
  "repairs",
  "travel",
  "meals",
  "marketing",
  "software",
  "fees",
  "other",
] as const

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")

export const expenseInputSchema = z.object({
  spentOn: day,
  amount: z.union([z.string(), z.number()]).transform((v, ctx) => {
    const cents = parseMoney(String(v))
    if (cents === null || cents <= 0) {
      ctx.addIssue({ code: "custom", message: "Enter an amount like 1250 or 1,250.50" })
      return z.NEVER
    }
    return cents
  }),
  currency: z.enum(CURRENCIES),
  category: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Choose a category")
    .max(60)
    .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u, "Letters, numbers, spaces, - and _"),
  description: z.string().trim().min(1, "Say what it was for").max(500),
  paidVia: z.enum(EXPENSE_PAID_VIA),
  departmentId: z
    .union([z.uuid(), z.literal(""), z.null()])
    .optional()
    .transform((v) => v || null),
})

export type ExpenseInput = z.input<typeof expenseInputSchema>

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
