// Preserve the existing limits: sale lines use seven whole digits;
// stock counts allow nine and may explicitly opt into zero.
function thousandths(m: RegExpExecArray | null, allowZero: boolean): number | null {
  if (!m) return null
  const milli = Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0"))
  return milli === 0 && !allowZero ? null : milli
}

export function parseQuantity(input: string) {
  return thousandths(/^(\d{1,7})(?:\.(\d{1,3}))?$/.exec(input.replace(/[\s,]/g, "")), false)
}

export function parseStockQuantity(input: string, opts: { allowZero?: boolean } = {}) {
  return thousandths(
    /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(input.replace(/[\s,]/g, "")),
    opts.allowZero === true,
  )
}

export const formatQuantity = (milli: number) =>
  (milli / 1000).toLocaleString("en", { maximumFractionDigits: 3 })

export const formatStockQuantity = (milli: number, unit?: string) =>
  `${formatQuantity(milli)}${unit ? ` ${unit}` : ""}`
