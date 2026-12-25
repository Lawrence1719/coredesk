import { CURRENCIES, formatMoney, parseMoney } from "@templates/core"
import { z } from "zod"

export { CURRENCIES, formatMoney }

/** Keep in step with the database (packages/db/src/schema/approvals.ts). */
export const APPROVAL_DOC_TYPES = [
  "purchase_requisition",
  "purchase_order",
  "supplier_bill",
  "expense",
  "discount",
  "pos_refund",
  "stock_variance",
  "production_time",
  "production_release",
] as const
export type ApprovalDocType = (typeof APPROVAL_DOC_TYPES)[number]

export const DOC_TYPE_LABELS: Record<ApprovalDocType, string> = {
  purchase_requisition: "Purchase requests",
  purchase_order: "Purchase orders",
  supplier_bill: "Supplier bills",
  expense: "Expenses",
  discount: "Discounts",
  pos_refund: "POS refunds",
  stock_variance: "Stock count variances",
  production_time: "Production card time",
  production_release: "Work order releases",
}

export const APPROVER_TYPES = ["role", "user", "manager", "department_head"] as const
export type ApproverType = (typeof APPROVER_TYPES)[number]

export const APPROVER_LABELS: Record<ApproverType, string> = {
  role: "Anyone with a role",
  user: "A specific person",
  manager: "The requester's manager",
  department_head: "The department head",
}

export const APPROVAL_ROLES = ["owner", "admin", "assigned"] as const

export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number]

export const MAX_STEPS = 5

const optionalUuid = z
  .union([z.uuid(), z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null)

const stepSchema = z
  .object({
    approverType: z.enum(APPROVER_TYPES),
    approverRole: z
      .union([z.enum(APPROVAL_ROLES), z.literal(""), z.null()])
      .optional()
      .transform((v) => v || null),
    approverUserId: optionalUuid,
  })
  .superRefine((s, ctx) => {
    if (s.approverType === "role" && !s.approverRole)
      ctx.addIssue({ code: "custom", path: ["approverRole"], message: "Choose a role" })
    if (s.approverType === "user" && !s.approverUserId)
      ctx.addIssue({ code: "custom", path: ["approverUserId"], message: "Choose a person" })
  })
  .transform((s) => ({
    approverType: s.approverType,
    approverRole: s.approverType === "role" ? s.approverRole : null,
    approverUserId: s.approverType === "user" ? s.approverUserId : null,
  }))

export const ruleInputSchema = z
  .object({
    docType: z
      .enum(APPROVAL_DOC_TYPES)
      .refine(
        (v): boolean => v !== "production_release" && v !== "production_time",
        "Use Production setup for work order releases.",
      ),
    name: z.string().trim().min(1, "Give the rule a name").max(120),
    /** From this amount up. Empty means any amount. */
    minAmount: z
      .union([z.string(), z.number(), z.null()])
      .optional()
      .transform((v, ctx) => {
        if (v === null || v === undefined || String(v).trim() === "") return null
        const cents = parseMoney(String(v))
        if (cents === null) {
          ctx.addIssue({ code: "custom", message: "Enter an amount like 1250 or 1,250.50" })
          return z.NEVER
        }
        return cents
      }),
    currency: z.enum(CURRENCIES).default("USD"),
    departmentId: optionalUuid,
    category: z
      .string()
      .trim()
      .max(60)
      .nullish()
      .transform((v) => (v ? v.toLowerCase() : null)),
    active: z.boolean().default(true),
    steps: z
      .array(stepSchema)
      .min(1, "Add at least one approver")
      .max(MAX_STEPS, `At most ${MAX_STEPS} steps`),
  })
  .transform((r) => ({ ...r, currency: r.minAmount === null ? null : r.currency }))

export type RuleInput = z.input<typeof ruleInputSchema>
export type RuleData = z.output<typeof ruleInputSchema>

/** What a document tells the engine when it asks for approval. */
export type ApprovalSubject = {
  docType: ApprovalDocType
  docId: string
  title: string
  link: string
  amountCents: number
  currency: string
  departmentId?: string | null
  retailPayload?: Record<string, unknown>
  category?: string | null
}

type MatchableRule = {
  id: string
  docType: string
  active: boolean
  minAmountCents: number | null
  currency: string | null
  departmentId: string | null
  category: string | null
  createdAt: Date
}

/**
 * The rule that applies to a document, or null if none does (no approval
 * needed). A rule matches when every condition it sets is met. Among
 * matches, the most specific wins: department beats category beats amount;
 * between amount rules, the highest threshold wins (a big purchase gets the
 * stricter rule); then the oldest.
 */
export function pickRule<R extends MatchableRule>(
  rules: R[],
  s: Pick<ApprovalSubject, "docType" | "amountCents" | "currency" | "departmentId" | "category">,
): R | null {
  const category = s.category?.toLowerCase() ?? null
  const matches = rules.filter(
    (r) =>
      r.active &&
      r.docType === s.docType &&
      (r.minAmountCents === null ||
        (r.currency === s.currency && s.amountCents >= r.minAmountCents)) &&
      (r.departmentId === null || r.departmentId === (s.departmentId ?? null)) &&
      (r.category === null || r.category === category),
  )
  const score = (r: R) =>
    (r.departmentId ? 4 : 0) + (r.category ? 2 : 0) + (r.minAmountCents !== null ? 1 : 0)
  matches.sort(
    (a, b) =>
      score(b) - score(a) ||
      (b.minAmountCents ?? -1) - (a.minAmountCents ?? -1) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  )
  return matches[0] ?? null
}

export function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {}
  for (const i of error.issues) out[i.path.join(".") || "_form"] ??= i.message
  return out
}
