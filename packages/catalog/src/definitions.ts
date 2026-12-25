import { CURRENCIES, parseMoney } from "@templates/core"
import { z } from "zod"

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

/** Product identity and pricing shared by the stockroom and the till. */
export const catalogInputSchema = z.object({
  sku: z
    .string()
    .nullish()
    .transform((v) => v?.trim() ?? "")
    .pipe(
      z
        .string()
        .max(40, "Keep it under 40 characters")
        .regex(/^[A-Za-z0-9._/-]*$/, "Letters, numbers, . _ / and - only"),
    ),
  name: required(120, "Give it a name"),
  description: text(2000),
  category: text(60),
  barcode: text(64).refine(
    (v) => v === null || /^[A-Za-z0-9-]+$/.test(v),
    "Letters and numbers only",
  ),
  unit: required(12, "Enter a unit like pcs or kg"),
  currency: z.enum(CURRENCIES, "Choose a currency"),
  price: money(),
})

export const untrackedInputSchema = catalogInputSchema.extend({
  kind: z.enum(["good", "service"]),
})
export type UntrackedInput = z.input<typeof untrackedInputSchema>

/** Keep SKU, unit, currency and stock identity stable for historical receipts. */
const editFields = catalogInputSchema
  .pick({ name: true, barcode: true, category: true, description: true, price: true })
  .extend({
    price: z
      .string()
      .trim()
      .regex(/^\d{1,13}(?:\.\d{1,2})?$/, "Enter a price like 12.50, without separators.")
      .transform((v) => parseMoney(v)!),
  })
  .strict()
export const catalogChangeSchema = z.object({
  id: z.uuid(),
  version: z.string().regex(/^\d+$/),
  currency: z.string().length(3),
  change: z.discriminatedUnion("action", [
    z.object({ action: z.literal("edit"), fields: editFields }),
    z.object({ action: z.enum(["archive", "restore"]) }),
  ]),
})
export type CatalogChange = z.input<typeof catalogChangeSchema>
