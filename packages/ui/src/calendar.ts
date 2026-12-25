// Calendar values are civil days, not instants. Do all arithmetic in UTC so
// daylight saving and the browser's offset never move a selected date.
const pad = (n: number) => String(n).padStart(2, "0")
export const iso = (d: Date) =>
  `${String(d.getUTCFullYear()).padStart(4, "0")}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

export function parse(day?: string) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) return null
  const d = new Date(day + "T00:00:00Z")
  return iso(d) === day ? d : null
}
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
export function addMonths(d: Date, n: number) {
  const target = new Date(d)
  target.setUTCMonth(d.getUTCMonth() + n, 1)
  const end = new Date(target)
  end.setUTCMonth(target.getUTCMonth() + 1, 0)
  target.setUTCDate(Math.min(d.getUTCDate(), end.getUTCDate()))
  return target
}

// ISO civil dates sort chronologically, including when picking across years.
export function orderedRange(first: string, second: string) {
  return first <= second ? { from: first, to: second } : { from: second, to: first }
}

export function localDay(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function calendarBounds(min?: string, max?: string) {
  const first = parse(min) ?? new Date("0001-01-01T00:00:00Z")
  const last = parse(max) ?? new Date("9999-12-31T00:00:00Z")
  const allowed = (d: Date) => d >= first && d <= last
  const clamp = (d: Date) => (d < first ? first : d > last ? last : d)
  return { first, last, allowed, clamp }
}

// Keep partial values invalid instead of treating a half-filled optional
// timestamp as an empty field (which can mean "now" in the CRM).
export function localTimestamp(day: string, time: string) {
  return day || time ? `${day}T${time}` : ""
}
