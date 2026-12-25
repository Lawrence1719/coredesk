export const importKinds = ["customers", "products", "catalog"] as const
export type ImportKind = (typeof importKinds)[number]
export const maxRows = 250
export const maxBytes = 512 * 1024
export const maxColumns = 40

const common = ["name", "unit", "currency", "price"]
const more = ["sku", "category", "barcode", "description"]

export const sheets: Record<
  ImportKind,
  { label: string; required: string[]; optional: string[]; readOnly: string[]; hint: string }
> = {
  customers: {
    label: "customers",
    required: ["name"],
    optional: ["type", "status", "email", "phone", "website", "address", "tags"],
    readOnly: ["owner", "created_at", "contact_reference"],
    hint: "Use company or person for type and lead, active or inactive for status. Blank values default to company and active. Owners and creation dates aren’t imported.",
  },
  products: {
    label: "products",
    required: common,
    optional: [...more, "cost", "reorder_point", "reorder_qty", "replenishment"],
    readOnly: ["on_hand", "status"],
    hint: "Leave SKU blank for automatic numbering. New products start active with zero stock. Status and on-hand quantities are ignored. Use Receive stock for opening balances.",
  },
  catalog: {
    label: "POS items",
    required: [...common, "kind"],
    optional: more,
    readOnly: [],
    hint: "Leave SKU blank for automatic numbering. Use good or service for kind. These items don’t track stock. Currency must match the till.",
  },
}
export type ImportRow = { line: number; values: string[] }
export type ImportReview = { line: number; name: string; detail: string; error?: string }
export type ImportResult =
  { error: string } | { rows: ImportReview[] } | { created: number; assigned?: ImportReview[] }
export function sheetColumns(kind: ImportKind) {
  const { required, optional } = sheets[kind]
  return [...required, ...optional]
}
