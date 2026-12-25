import { timeOffInputSchema } from "@templates/bookings/definitions"
import { activityInputSchema } from "@templates/crm/definitions"
import { expect, it } from "vitest"
import {
  addDays,
  addMonths,
  calendarBounds,
  iso,
  localTimestamp,
  orderedRange,
  parse,
} from "../../packages/ui/src/calendar"

function day(s: string) {
  const parsed = parse(s)
  if (!parsed) throw Error("Invalid fixture " + s)
  return parsed
}

it("round-trips civil dates, rejects rollover and keeps leap days independent of local time", () => {
  for (const d of ["2024-02-29", "2026-03-08", "2026-11-01", "0099-12-31"])
    expect(iso(day(d))).toBe(d)
  for (const d of ["not a day", "2025-02-29", "2024-02-30", "2026-13-01", "0000-02-22"])
    expect(parse(d)).toBeNull()
  expect(iso(addDays(day("2026-03-08"), 1))).toBe("2026-03-09")
  expect(iso(addDays(day("2026-11-01"), -1))).toBe("2026-10-31")
})

it("orders date range endpoints across years and keeps same-day filters inclusive", () => {
  const range = { from: "2026-12-31", to: "2027-01-02" }
  expect(orderedRange(range.from, range.to)).toEqual(range)
  expect(orderedRange(range.to, range.from)).toEqual(range)
  expect(orderedRange("2024-02-29", "2024-02-29")).toEqual({
    from: "2024-02-29",
    to: "2024-02-29",
  })
})

it("clamps month and year jumps without skipping the target month", () => {
  expect(iso(addMonths(day("2024-01-31"), 1))).toBe("2024-02-29")
  expect(iso(addMonths(day("2024-02-29"), 12))).toBe("2025-02-28")
  expect(iso(addMonths(day("2026-01-31"), -1))).toBe("2025-12-31")
})

it("keeps focus inside inclusive limits, including one-day booking windows", () => {
  const range = calendarBounds("2027-01-30", "2027-02-02")
  expect(iso(range.clamp(day("2026-10-04")))).toBe("2027-01-30")
  expect(iso(range.clamp(day("2027-03-02")))).toBe("2027-02-02")
  expect(range.allowed(day("2027-01-30"))).toBe(true)
  expect(range.allowed(day("2027-02-02"))).toBe(true)
  expect(range.allowed(day("2027-02-03"))).toBe(false)
  const one = calendarBounds("2026-12-24", "2026-12-24")
  expect(iso(one.clamp(day("2027-01-01")))).toBe("2026-12-24")
})

it("keeps wall-clock minutes for booking time off and rejects partial CRM entries instead of logging now", () => {
  const startsAt = localTimestamp("2027-03-02", "09:15")
  expect(startsAt).toBe("2027-03-02T09:15")
  expect(
    timeOffInputSchema.safeParse({
      resourceId: crypto.randomUUID(),
      startsAt,
      endsAt: localTimestamp("2027-03-02", "10:00"),
    }).success,
  ).toBe(true)
  const log = (occurredAt: string) =>
    activityInputSchema.safeParse({ kind: "note", body: "Follow up", occurredAt }).success
  expect(log(localTimestamp("", ""))).toBe(true)
  expect(log(localTimestamp("2026-03-02", ""))).toBe(false)
  expect(log(localTimestamp("", "09:15"))).toBe(false)
})
