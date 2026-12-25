import "server-only"
import { db, type Transaction } from "@templates/db"
import {
  employee,
  hrHoliday,
  leaveRequest,
  leaveType,
  payrollAdjustment,
} from "@templates/db/schema"
import { and, asc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm"
import {
  addDays,
  countLeave,
  frequencies,
  isDay,
  isoWeekday,
  type PayItem,
  payPeriod,
  today,
  weekStart,
} from "./definitions"
import { getHrSettings, type HrContext, readTimesheet } from "./service"

type Org = Pick<HrContext, "orgId">
export type PayrollOptions = { week?: string; overtime?: string; frequency?: string }
const multipliers = ["1", "1.25", "1.5", "2"] as const

// Round the final amount once, not each shift or each fraction of a leave day.
function prorate(rate: number, units: number, denominator: number, currency: string) {
  const quantum = currency === "JPY" ? 100n : 1n
  const divisor = BigInt(denominator) * quantum
  return Number(((BigInt(rate) * BigInt(units) + divisor / 2n) / divisor) * quantum)
}

/** Private HR report. Read the clock, rates and leave from one database snapshot. */
export async function weeklyPayroll(ctx: Org, opts: PayrollOptions = {}) {
  return db.transaction((tx) => readPayroll(tx, ctx, opts), { isolationLevel: "repeatable read" })
}
export type PayrollWeek = Awaited<ReturnType<typeof weeklyPayroll>>

export function payrollWeek(opts: PayrollOptions, timeZone: string) {
  const frequency = frequencies.find((f) => f === opts.frequency) ?? "weekly"
  const current = payPeriod(today(timeZone), frequency).week
  const day =
    opts.week && isDay(opts.week) && opts.week >= "1900-01-01" && opts.week < "9999-01-01"
      ? opts.week
      : addDays(current, -1)
  return { ...payPeriod(day, frequency), current, frequency }
}

// Use the same local start-day convention as Attendance. Within a split week,
// only minutes falling inside this period are paid, but prior hours use up the threshold.
async function periodClock(
  tx: Transaction,
  ctx: Org,
  settings: Awaited<ReturnType<typeof getHrSettings>>,
  start: string,
  end: string,
) {
  const days: string[] = []
  const clock = new Map<
    string,
    { totalMinutes: number; overtimeMinutes: number; open: boolean; days: Map<string, number> }
  >()
  const threshold = settings.weeklyHours * 60
  for (let week = weekStart(start); week <= end; week = addDays(week, 7)) {
    const sheet = await readTimesheet(ctx, { week }, settings, tx)
    days.push(...sheet.days.filter((d) => d >= start && d <= end))
    for (const p of sheet.people) {
      if (!p.entries.some((e) => e.day >= start && e.day <= end)) continue
      const row = clock.get(p.employeeId) ?? {
        totalMinutes: 0,
        overtimeMinutes: 0,
        open: false,
        days: new Map<string, number>(),
      }
      row.open ||= p.entries.some((e) => e.day <= end && !e.clockOut)
      let used = 0
      for (const { day, minutes } of p.days) {
        if (day > end) break
        if (day >= start) {
          row.days.set(day, minutes)
          row.totalMinutes += minutes
          row.overtimeMinutes += Math.max(0, minutes - Math.max(0, threshold - used))
        }
        used += minutes
      }
      clock.set(p.employeeId, row)
    }
  }
  return { days, clock }
}

export function netTotals(report: PayrollWeek) {
  const totals = new Map<string, number>()
  for (const p of report.people) {
    const net = p.netCents ?? p.grossCents
    if (p.currency && net !== null) totals.set(p.currency, (totals.get(p.currency) ?? 0) + net)
  }
  return report.totals.map((t) => ({ currency: t.currency, cents: totals.get(t.currency) ?? 0 }))
}

export async function readPayroll(
  tx: Transaction,
  ctx: Org,
  opts: PayrollOptions,
  config?: Awaited<ReturnType<typeof getHrSettings>>,
) {
  const settings = config ?? (await getHrSettings(ctx, tx))
  const { week, end, current, frequency } = payrollWeek(opts, settings.timeZone)
  const overtime = multipliers.find((v) => v === opts.overtime) ?? "1"
  const { days, clock } = await periodClock(tx, ctx, settings, week, end)
  const adjustments = await tx
    .select()
    .from(payrollAdjustment)
    .where(
      and(
        eq(payrollAdjustment.orgId, ctx.orgId),
        eq(payrollAdjustment.start, week),
        eq(payrollAdjustment.frequency, frequency),
      ),
    )
  const byPerson = new Map(
    adjustments
      .filter((row) => Array.isArray(row.items) && row.items.length)
      .map((row) => [row.employeeId, row]),
  )
  const periods = frequency === "weekly" ? 52 : frequency === "monthly" ? 12 : 24
  const periodDays = days.filter((day) => settings.workDays.includes(isoWeekday(day))).length
  const staff = await tx
    .select({
      id: employee.id,
      businessRef: employee.businessRef,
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
          byPerson.size ? inArray(employee.id, [...byPerson.keys()]) : undefined,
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
    if (byPerson.has(id) && (person.start > end || (person.end && person.end < week)))
      flags.add("Check employment dates")
    if (times?.open) flags.add("Close shift")
    for (const day of days) {
      const worked = times?.days.get(day) ?? 0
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
          ? prorate(rateCents, scheduled * 2 - unpaid, periods * periodDays * 2, currency)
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
    const baseCents = grossCents
    const adjustment = byPerson.get(id)
    const items = (adjustment?.items ?? []) as PayItem[]
    let netCents: number | null = null
    if (items.length && adjustment?.currency !== currency) flags.add("Review adjustment currency")
    if (grossCents !== null) {
      let deductions = 0
      for (const item of items) {
        if (item.kind === "bonus" || item.kind === "allowance") grossCents += item.cents
        else deductions += item.cents
      }
      netCents = grossCents - deductions
      if (netCents < 0 || !Number.isSafeInteger(grossCents)) flags.add("Review adjustments")
      if (flags.size) grossCents = netCents = null
    }
    return {
      ...person,
      items,
      baseCents,
      netCents,
      adjustmentCurrency: items.length ? adjustment?.currency : null,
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
    frequency,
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
