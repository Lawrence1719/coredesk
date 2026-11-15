import { z } from "zod"

/**
 * What a business uses, and how. Every module and option has a default, so a
 * new business works out of the box and a stored document only holds what
 * was changed. Safe to import in the browser.
 *
 * Adding an option: add it to `featuresSchema` with a default and to
 * `FEATURE_DEFAULTS`. Nothing to migrate.
 */

export const MODULES = [
  "crm",
  "orders",
  "purchasing",
  "payables",
  "production",
  "jobs",
  "pos",
  "invoicing",
  "bookings",
  "memberships",
  "hr",
  "inventory",
  "tasks",
  "projects",
  "files",
  "forms",
  "expenses",
] as const
export type ModuleKey = (typeof MODULES)[number]

export const MODULE_LABELS: Record<ModuleKey, { title: string; description: string }> = {
  crm: { title: "Customers and deals", description: "Contacts, companies and a sales pipeline." },
  orders: { title: "Orders", description: "Sales orders, picking and delivery." },
  payables: {
    title: "Bills to pay",
    description: "Supplier bills checked against orders, payments and credits.",
  },
  jobs: {
    title: "Jobs",
    description: "Custom work to a customer's spec: stages, materials, labour, sign-off, billing.",
  },
  production: {
    title: "Production",
    description: "Recipes, work orders, material planning and product costs.",
  },
  purchasing: {
    title: "Purchasing",
    description: "Suppliers, purchase requests, orders, receiving and returns.",
  },
  pos: { title: "Point of sale", description: "A till for walk-in sales, shifts and refunds." },
  invoicing: { title: "Invoices", description: "Quotes, invoices and payments received." },
  bookings: { title: "Bookings", description: "Appointments for services, staff and rooms." },
  memberships: { title: "Memberships", description: "Plans, renewals and check-ins." },
  hr: { title: "Staff", description: "People, departments, time and leave." },
  inventory: { title: "Inventory", description: "Products, stock levels and reordering." },
  tasks: { title: "Tasks", description: "To-dos, including ones the system raises." },
  projects: { title: "Projects", description: "Boards that group tasks." },
  files: { title: "Files", description: "Shared documents and attachments." },
  forms: { title: "Forms", description: "Intake forms and surveys." },
  expenses: { title: "Expenses", description: "Money spent, with optional approval." },
}

const modulesSchema = z.object(
  Object.fromEntries(MODULES.map((m) => [m, z.boolean()])) as Record<ModuleKey, z.ZodBoolean>,
)

const validTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export const QUOTE_POLICIES = ["never", "above", "always"] as const
export const CONSUMPTION_MODES = ["backflush", "manual"] as const
export const COSTING_LEVELS = ["materials", "materials_labour", "full"] as const
export const MATCH_MODES = ["none", "two_way", "three_way"] as const
export type MatchMode = (typeof MATCH_MODES)[number]
export type QuotePolicy = (typeof QUOTE_POLICIES)[number]

export const featuresSchema = z.object({
  /** Defaults new modules start from. */
  business: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code"),
    timeZone: z.string().min(1).max(64).refine(validTimeZone, "Unknown time zone"),
  }),
  modules: modulesSchema,
  approvals: z.object({
    /** Off: every document is approved as soon as it's submitted. */
    enabled: z.boolean(),
    /** Let someone approve their own request when they're an eligible approver. */
    allowSelfApproval: z.boolean(),
  }),
  /** How buying works. */
  purchasing: z.object({
    /** Every purchase order must come from an approved purchase request. */
    requireRequest: z.boolean(),
    /** Ask suppliers for quotes before ordering: never, above an amount, or always. */
    quotes: z.enum(QUOTE_POLICIES),
    /** With "above": requests from this estimated amount (cents) need quotes. */
    quotesAboveCents: z.number().int().min(0).max(1e13),
    /** How many quotes are needed before one can be chosen. */
    quotesMin: z.number().int().min(1).max(5),
    /** Check goods at receiving: record accepted and rejected quantities. */
    receivingQc: z.boolean(),
    /** Accept deliveries in parts. Off: each line arrives in full, at once. */
    partialReceipts: z.boolean(),
    /** How much more than ordered may be accepted, in percent. */
    overReceiptPercent: z.number().int().min(0).max(100),
    /** Products falling to their reorder point are added to a draft purchase request. */
    autoRequestOnLowStock: z.boolean(),
  }),
  /** How supplier bills are checked and paid. */
  payables: z.object({
    /**
     * Check bills against the purchase order: none, two-way (ordered
     * quantity and price) or three-way (also what actually arrived).
     */
    matching: z.enum(MATCH_MODES),
    /** How far a billed price may be from the order's, in percent. */
    priceTolerancePercent: z.number().int().min(0).max(100),
    /** How far a billed quantity may exceed what's billable, in percent. */
    qtyTolerancePercent: z.number().int().min(0).max(100),
    /** When a bill doesn't match: hold it for someone to release, or refuse it. */
    onMismatch: z.enum(["hold", "block"]),
    /** Days to pay when the supplier has no terms. */
    defaultTermsDays: z.number().int().min(0).max(365),
  }),
  /** How making things works. */
  production: z.object({
    /** Use materials automatically when output is reported, or issue them by hand first. */
    consumption: z.enum(CONSUMPTION_MODES),
    /** What a made product costs: materials only, plus labour, or plus overhead too. */
    costing: z.enum(COSTING_LEVELS),
    /** With full costing: overhead as a percent of materials and labour. */
    overheadPercent: z.number().int().min(0).max(500),
    /** Set the product's cost to what the last batch cost. */
    updateProductCost: z.boolean(),
    /** How much more than planned may be reported, in percent. */
    overProducePercent: z.number().int().min(0).max(100),
    /** Products made ahead get a draft work order at their reorder point. */
    autoWorkOrderOnLowStock: z.boolean(),
    /** Confirmed customer orders get draft work orders for products made to order. */
    workOrdersFromSalesOrders: z.boolean(),
    /** Releasing a work order asks Purchasing for the materials that are short. */
    requestShortagesOnRelease: z.boolean(),
  }),
  /** How custom jobs work. */
  jobs: z.object({
    /** The stages every new job moves through, in order. */
    stages: z.array(z.string().trim().min(1).max(40)).min(1).max(12),
    /** The customer signs off the finished work before the job can be completed. */
    requireSignOff: z.boolean(),
    /** Bill the quoted price, or what it really cost plus a markup. */
    pricing: z.enum(["fixed", "cost_plus"]),
    markupPercent: z.number().int().min(0).max(1000),
    /** Invoice this share of a fixed price up front when the job starts (0 for none). */
    depositPercent: z.number().int().min(0).max(100),
    /** Per hour, in cents, for labour logged without its own rate. */
    labourRateCents: z.number().int().min(0).max(1e9),
  }),
  /** What happens on its own when something happens elsewhere. */
  automation: z.object({
    /** A won deal becomes a draft sales order. */
    wonDealCreatesOrder: z.boolean(),
  }),
})

export type Features = z.infer<typeof featuresSchema>

export const FEATURE_DEFAULTS: Features = {
  business: { currency: "USD", timeZone: "UTC" },
  modules: Object.fromEntries(MODULES.map((m) => [m, true])) as Record<ModuleKey, boolean>,
  approvals: { enabled: true, allowSelfApproval: false },
  purchasing: {
    requireRequest: false,
    quotes: "never",
    quotesAboveCents: 0,
    quotesMin: 2,
    receivingQc: false,
    partialReceipts: true,
    overReceiptPercent: 0,
    autoRequestOnLowStock: true,
  },
  payables: {
    matching: "three_way",
    priceTolerancePercent: 0,
    qtyTolerancePercent: 0,
    onMismatch: "hold",
    defaultTermsDays: 30,
  },
  production: {
    consumption: "backflush",
    costing: "materials_labour",
    overheadPercent: 0,
    updateProductCost: true,
    overProducePercent: 0,
    autoWorkOrderOnLowStock: true,
    workOrdersFromSalesOrders: true,
    requestShortagesOnRelease: false,
  },
  jobs: {
    stages: ["Design", "Materials", "Fabrication", "Finishing", "Delivery"],
    requireSignOff: false,
    pricing: "fixed",
    markupPercent: 25,
    depositPercent: 0,
    labourRateCents: 1500,
  },
  automation: { wonDealCreatesOrder: true },
}

/** A partial change, e.g. `{ modules: { pos: false } }`. */
export type FeaturesPatch = {
  [K in keyof Features]?: Partial<Features[K]>
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/**
 * Lays `stored` over `base`, key by key, keeping only keys `base` knows and
 * values of the same kind. Unknown or malformed values fall back to the
 * default, so an old or hand-edited document can never break the app.
 */
export function mergeFeatures(base: Features, stored: unknown): Features {
  const walk = (b: unknown, s: unknown): unknown => {
    if (isObject(b)) {
      const out: Record<string, unknown> = {}
      for (const k of Object.keys(b)) out[k] = walk(b[k], isObject(s) ? s[k] : undefined)
      return out
    }
    return typeof s === typeof b ? s : b
  }
  const merged = walk(base, stored) as Record<string, Record<string, unknown>>
  const r = featuresSchema.safeParse(merged)
  if (r.success) return r.data
  // Put back the default for each value that doesn't validate.
  for (const issue of r.error.issues) {
    const [group, key] = issue.path as [string, string]
    const g = merged[group]
    const d = (base as unknown as Record<string, Record<string, unknown>>)[group]
    if (g && d && key in d) g[key] = d[key]
  }
  return featuresSchema.parse(merged)
}

/** Validates a patch: only known keys, right types. Returns null if invalid. */
export function parsePatch(patch: unknown): FeaturesPatch | null {
  const r = featuresSchema
    .extend({
      business: featuresSchema.shape.business.partial().strict(),
      modules: modulesSchema.partial().strict(),
      approvals: featuresSchema.shape.approvals.partial().strict(),
      purchasing: featuresSchema.shape.purchasing.partial().strict(),
      payables: featuresSchema.shape.payables.partial().strict(),
      production: featuresSchema.shape.production.partial().strict(),
      jobs: featuresSchema.shape.jobs.partial().strict(),
      automation: featuresSchema.shape.automation.partial().strict(),
    })
    .partial()
    .strict()
    .safeParse(patch)
  return r.success ? (r.data as FeaturesPatch) : null
}
