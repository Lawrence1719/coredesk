import { isDay } from "@templates/core"
import { z } from "zod"

export const fieldTargets = ["customer", "product", "catalog_item"] as const
export type FieldTarget = (typeof fieldTargets)[number]
export const fieldModules = { customer: "crm", product: "inventory", catalog_item: "pos" } as const
export const fieldLabels = {
  customer: "Customers",
  product: "Inventory products",
  catalog_item: "POS items",
}
export const fieldTypes = ["text", "number", "date", "select", "boolean"] as const
export const typeLabels = {
  text: "Text",
  number: "Number",
  date: "Date",
  select: "Dropdown",
  boolean: "Yes / No",
}
const label = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{Cc}]+$/u)
export const definitionSchema = z
  .object({
    id: z.uuid(),
    label,
    kind: z.enum(fieldTypes),
    required: z.boolean(),
    archived: z.boolean(),
    options: z.array(label).max(20),
  })
  .refine((f) =>
    f.kind === "select"
      ? f.options.length >= 2 &&
        new Set(f.options.map((v) => v.toLowerCase())).size === f.options.length
      : f.options.length === 0,
  )
export type FieldDefinition = z.infer<typeof definitionSchema>
export type FieldData = {
  orgId: string
  fields: FieldDefinition[]
  schemaVersion: number
  recordVersion: number
  values: Record<string, string>
}
export type FieldInput = Pick<FieldData, "schemaVersion" | "recordVersion" | "values">
export const fieldName = (id: string) => "custom." + id
export const sheetField = (field: FieldDefinition) => "field:" + field.label
export const inputSchema = z.object({
  schemaVersion: z.int().nonnegative(),
  recordVersion: z.int().nonnegative(),
  values: z.record(z.uuid(), z.string().max(4096)),
})
export class FieldError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export function checkedValues(fields: FieldDefinition[], values: Record<string, string>) {
  const errors: Record<string, string> = {},
    valid: Record<string, string> = {}
  const active = fields.filter((f) => !f.archived)
  if (Object.keys(values).some((id) => !active.some((f) => f.id === id)))
    throw new FieldError("The fields changed. Reload and try again.")
  for (const f of active) {
    const value = values[f.id]?.trim() ?? "",
      name = fieldName(f.id)
    if (!value) {
      if (f.required) errors[name] = f.label + " is required."
      continue
    }
    if (value.length > 500 || /[\u0000-\u001f]/.test(value))
      errors[name] = "Enter up to 500 characters on one line."
    else if (f.kind === "number" && !/^-?\d+(?:\.\d+)?$/.test(value))
      errors[name] = "Enter a number like 12.5."
    else if (f.kind === "date" && !isDay(value)) errors[name] = "Enter a valid date (YYYY-MM-DD)."
    else if (f.kind === "boolean" && !["Yes", "No"].includes(value))
      errors[name] = "Choose Yes or No."
    else if (f.kind === "select" && !f.options.includes(value))
      errors[name] = "Choose an option from the list."
    else valid[f.id] = value
  }
  if (Object.keys(errors).length)
    throw new FieldError("Check the highlighted custom fields.", errors)
  return valid
}
