import "server-only"
import { db, type Transaction } from "@templates/db"
import { employee, hrHoliday, leaveRequest, leaveType } from "@templates/db/schema"
import { and, asc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm"
import { addDays, countLeave, isDay, isoWeekday, today, weekStart } from "./definitions"
import { getHrSettings, type HrContext, readTimesheet } from "./service"

type Org = Pick<HrContext, "orgId">
type Options = { week?: string; overtime?: string }
const multipliers = ["1", "1.25", "1.5", "2"] as const

// Round the final amount once, not each shift or each fraction of a leave day.
function prorate(rate: number, units: number, denominator: number, currency: string) {
  const quantum = currency === "JPY" ? 100n : 1n
  const divisor = BigInt(denominator) * quantum
  return Number(((BigInt(rate) * BigInt(units) + divisor / 2n) / divisor) * quantum)
}

/** Private HR report. Read the clock, rates and leave from one database snapshot. */
export async function weeklyPayroll(ctx: Org, opts: Options = {}) {
  return db.transaction((tx) => readPayroll(tx, ctx, opts), { isolationLevel: "repeatable read" })
}
export type PayrollWeek = Awaited<ReturnType<typeof weeklyPayroll>>

export function payrollWeek(opts: Options, timeZone: string) {
  const current = weekStart(today(timeZone))
  const week =
    opts.week && isDay(opts.week) && opts.week >= "1900-01-01" && opts.week < "9999-01-01"
      ? weekStart(opts.week)
      : addDays(current, -7)
  return { week, current }
}
export async function readPayroll(
  tx: Transaction,
  ctx: Org,
  opts: Options,
  config?: Awaited<ReturnType<typeof getHrSettings>>,
) {
  const settings = config ?? (await getHrSettings(ctx, tx))
  const { week, current } = payrollWeek(opts, settings.timeZone)
  const end = addDays(week, 6)
  const overtime = multipliers.find((v) => v === opts.overtime) ?? "1"
  const sheet = await readTimesheet(ctx, { week }, settings, tx)
  const clock = new Map(sheet.people.map((p) => [p.employeeId, p]))
  const staff = await tx
    .select({
      id: employee.id,
      name: employee.name,
      start: employee.startDate,
      end: employee.endDate,
      payType: employee.payType,
      rateCents: employee.payRateCents,
      currency: employee.payCurrency,
    })
    .from(employee)
    .where(
      and(
        eq(employee.orgId, ctx.orgId),
        or(
          and(
            lte(employee.startDate, end),
            or(isNull(employee.endDate), gte(employee.endDate, week)),
          ),
          clock.size ? inArray(employee.id, [...clock.keys()]) : undefined,
        ),
      ),
    )
    .orderBy(asc(employee.name), asc(employee.id))
  const daysOff = await tx
    .select({ day: hrHoliday.day })
    .from(hrHoliday)
    .where(and(eq(hrHoliday.orgId, ctx.orgId), gte(hrHoliday.day, week), lte(hrHoliday.day, end)))
  const calendar = { workDays: settings.workDays, holidays: new Set(daysOff.map((r) => r.day)) }
  const leaves = await tx
    .select({
      id: leaveRequest.id,
      employeeId: leaveRequest.employeeId,
      start: leaveRequest.startDay,
      end: leaveRequest.endDay,
      halfDay: leaveRequest.halfDay,
      paid: leaveType.paid,
      status: leaveRequest.status,
    })
    .from(leaveRequest)
    .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
    .where(
      and(
        eq(leaveRequest.orgId, ctx.orgId),
        inArray(leaveRequest.status, ["pending", "approved"]),
        lte(leaveRequest.startDay, end),
        gte(leaveRequest.endDay, week),
      ),
    )
  const byEmployee = new Map<string, typeof leaves>()
  for (const leave of leaves) {
    const group = byEmployee.get(leave.employeeId) ?? []
    group.push(leave)
    byEmployee.set(leave.employeeId, group)
  }
  const workDays = settings.workDays.length
  const people = staff.map((person) => {
    const { id, rateCents, currency, payType } = person
    const times = clock.get(id)
    const minutes = times?.totalMinutes ?? 0
    const overtimeMinutes = times?.overtimeMinutes ?? 0
    let paid = 0,
      unpaid = 0,
      scheduled = 0
    let pendingId: string | null = null
    const flags = new Set<string>()
    if (!rateCents || !currency || !payType) flags.add("Set pay rate")
    if (times?.open) flags.add("Close shift")
    for (const day of sheet.days) {
      const worked = times?.days.find((d) => d.day === day)?.minutes ?? 0
      if (day < person.start || (person.end && day > person.end)) {
        if (worked) flags.add("Check employment dates")
        continue
      }
      if (settings.workDays.includes(isoWeekday(day))) scheduled++
      const leave = byEmployee.get(id)?.find((l) => l.start <= day && l.end >= day)
      if (!leave) continue
      const halves = countLeave(day, day, { ...calendar, halfDay: leave.halfDay })
      if (!halves) continue
      if (leave.status === "pending") {
        pendingId ??= leave.id
        flags.add("Review leave")
        continue
      }
      if (worked && (halves === 2 || worked * workDays * 2 > settings.weeklyHours * 60))
        flags.add("Check shift during leave")
      if (leave.paid) paid += halves
      else unpaid += halves
    }
    let grossCents: number | null = null
    if (rateCents && currency && payType && !flags.size) {
      // Hourly units in quarter-minutes, plus paid halves at scheduled hours.
      // Salary includes paid days already; only unpaid days reduce the base.
      const quarters = minutes * 4 + overtimeMinutes * (Number(overtime) * 4 - 4)
      grossCents =
        payType === "salary"
          ? prorate(rateCents, scheduled * 2 - unpaid, 52 * workDays * 2, currency)
          : prorate(
              rateCents,
              quarters * workDays + paid * settings.weeklyHours * 120,
              240 * workDays,
              currency,
            )
      if (!Number.isSafeInteger(grossCents)) {
        flags.add("Check pay rate")
        grossCents = null
      }
    }
    return {
      ...person,
      pendingId,
      minutes: times?.open ? null : minutes,
      overtimeMinutes: times?.open ? null : overtimeMinutes,
      paid,
      unpaid,
      scheduled,
      grossCents,
      flags: [...flags],
    }
  })
  const totals = new Map<string, number>()
  for (const p of people)
    if (p.currency && p.grossCents !== null)
      totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.grossCents)
  return {
    week,
    end,
    current,
    timeZone: settings.timeZone,
    weeklyHours: settings.weeklyHours,
    workDays,
    overtime,
    multipliers,
    people,
    blocked: people.filter((p) => p.flags.length).length,
    totals: [...totals]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, cents]) => ({ currency, cents })),
  }
}
