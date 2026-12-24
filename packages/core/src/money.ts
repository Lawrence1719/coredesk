export const CURRENCIES = ["USD", "EUR", "GBP", "AUD", "CAD", "SGD", "PHP", "JPY"] as const

/** "1,250.50" → 125050. Parsed from the string so no float rounding is involved. */
export function parseMoney(input: string): number | null {
  const s = input.replace(/[\s,]/g, "")
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
}

export function formatMoney(cents: number, currency: string) {
  const zeroDecimal = currency === "JPY"
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: zeroDecimal ? 0 : 2,
  }).format(cents / 100)
}

/** "-1,250.5" → -125050. Negative prices are allowed for discount lines. */
export function parseSignedMoney(input: string): number | null {
  const s = input.replace(/[\s,]/g, "")
  const m = /^(-)?(\d{1,11})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  const cents = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"))
  return m[1] && cents !== 0 ? -cents : cents
}

/** "12" or "12.5" (percent) → 1200 or 1250 basis points. 0–100%. */
export function parsePercent(input: string): number | null {
  const s = input.replace(/[\s%]/g, "") || "0"
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
  return bp <= 10_000 ? bp : null
}

export const formatPercent = (bp: number) =>
  `${(bp / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`
/** Cents as a plain editable string: 125050 → "1250.50". */
export const centsToInput = (cents: number) => (cents / 100).toFixed(2)

/** a × b ÷ d, rounded half away from zero, in exact integer arithmetic. */
export function mulDivRound(a: number, b: number, d: number) {
  const n = BigInt(a) * BigInt(b)
  const neg = n < 0n
  const abs = neg ? -n : n
  const q = (abs * 2n + BigInt(d)) / (2n * BigInt(d))
  return Number(neg ? -q : q)
}

export const lineAmount = (quantityMilli: number, unitPriceCents: number) =>
  mulDivRound(quantityMilli, unitPriceCents, 1000)
export const lineTax = (amountCents: number, taxRateBp: number) =>
  mulDivRound(amountCents, taxRateBp, 10_000)

export type LineValues = { quantityMilli: number; unitPriceCents: number; taxRateBp: number }

/** Per-line amounts and document totals. Tax is rounded per line, then summed. */
export function computeTotals<L extends LineValues>(lines: L[]) {
  const computed = lines.map((l) => {
    const amountCents = lineAmount(l.quantityMilli, l.unitPriceCents)
    return { ...l, amountCents, taxCents: lineTax(amountCents, l.taxRateBp) }
  })
  const subtotalCents = computed.reduce((s, l) => s + l.amountCents, 0)
  const taxCents = computed.reduce((s, l) => s + l.taxCents, 0)
  return { lines: computed, subtotalCents, taxCents, totalCents: subtotalCents + taxCents }
}
