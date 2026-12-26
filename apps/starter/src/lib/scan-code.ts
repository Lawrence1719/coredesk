import { normalizeCardCode } from "@coredesk/memberships/definitions"

export type ScanKind = "member" | "product" | "barcode" | "production"

const card = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{24}$/
const production = /^CD:(WO|JC):([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i

/** Treat camera data as untrusted text, never as a destination or a search for a person. */
export function scanValue(kind: ScanKind, text: string) {
  const value = text.trim()
  if (!value || value.length > 64 || /\p{Cc}/u.test(value)) return null
  const token = normalizeCardCode(value)
  if (kind === "member") return card.test(token) ? token : null
  if (kind === "production") return production.test(value) ? value : null
  // Don't put a private card credential into a product search URL or barcode field.
  if (card.test(token)) return null
  // Catalog barcodes have a narrower alphabet than SKUs.
  if (/^[A-Za-z0-9-]+$/.test(value)) return value
  return kind === "product" && /^[A-Za-z0-9._/-]{1,40}$/.test(value) ? value : null
}

export function productionPath(value: string) {
  const match = production.exec(value)
  if (!match) return null
  const id = match[2]!.toLowerCase()
  return match[1]!.toUpperCase() === "WO"
    ? "/production/work-orders/" + id
    : "/production/job-cards?card=" + id
}
