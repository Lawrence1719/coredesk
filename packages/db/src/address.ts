import { z } from "zod"
import { countries } from "./countries"

export { countries }
export const addressKinds = ["Business", "Billing", "Shipping", "Other"] as const
const part = z.string().trim().max(120)
const entry = z.object({
  kind: z.enum(addressKinds),
  billing: z.boolean(),
  shipping: z.boolean(),
  street: z.string().trim().max(500),
  extra: part,
  country: z.string().refine((code) => !code || Object.hasOwn(countries, code), "Choose a country"),
  region: part,
  province: part,
  city: part,
  district: part,
  postal: z.string().trim().max(24),
})
export type Address = z.infer<typeof entry>

export function emptyAddress(street = ""): Address {
  return {
    kind: "Business",
    billing: true,
    shipping: true,
    street,
    extra: "",
    country: "",
    region: "",
    province: "",
    city: "",
    district: "",
    postal: "",
  }
}

export function formatAddress(a: Address) {
  const join = (separator: string, ...parts: string[]) =>
    parts
      .map((s) => s.trim())
      .filter(Boolean)
      .join(separator)
  const locality = join(", ", a.city, a.province, a.region)
  return join(
    "\n",
    a.street,
    a.extra,
    a.district,
    join(" ", locality, a.postal),
    Object.hasOwn(countries, a.country) ? (countries[a.country] ?? "") : "",
  )
}

export function preferredAddress(
  book: Address[] | null | undefined,
  use: "billing" | "shipping" | "primary" = "primary",
) {
  if (!book?.length) return null
  const selected =
    use === "primary" ? book.find((a) => a.kind === "Business") : book.find((a) => a[use])
  return formatAddress(selected ?? book[0]!)
}

export const addressBookSchema = z
  .array(entry)
  .max(10)
  .refine(
    (book) =>
      book.every(
        (a) => a.street || a.city || a.district || a.extra || a.province || a.region || a.postal,
      ),
    "Enter an address or remove the empty entry.",
  )
  .refine(
    (book) => book.every((a) => formatAddress(a).length <= 500),
    "Keep each address within 500 characters.",
  )
  .refine(
    (book) =>
      !book.length ||
      (book.filter((a) => a.billing).length === 1 && book.filter((a) => a.shipping).length === 1),
    "Choose one billing and one shipping default.",
  )

export const addressInput = (multiple = false) =>
  z
    .union([
      z
        .string()
        .max(32000)
        .transform((raw, ctx) => {
          try {
            return JSON.parse(raw) as unknown
          } catch {
            ctx.addIssue({ code: "custom", message: "Invalid address data." })
            return z.NEVER
          }
        }),
      z.array(z.unknown()),
    ])
    .pipe(addressBookSchema.max(multiple ? 10 : 1))
    .optional()

// Older clients and imports can still submit the single text field.
export function withAddress<T extends { address: string | null; addressBook?: Address[] }>(v: T) {
  return { ...v, address: v.addressBook ? preferredAddress(v.addressBook) : v.address }
}
