import "server-only"

import { db } from "@templates/db"
import {
  MONEY_IN_SOURCES,
  MONEY_OUT_SOURCES,
  MONEY_SOURCES,
  type MoneySource,
  moneyEntry,
} from "@templates/db/schema"
import { and, desc, eq, inArray, sql } from "drizzle-orm"

export { MONEY_IN_SOURCES, MONEY_OUT_SOURCES, MONEY_SOURCES, type MoneySource }

export const SOURCE_LABELS: Record<MoneySource, string> = {
  pos: "Till",
  invoice: "Invoices paid",
  booking: "Bookings",
  membership: "Memberships",
  purchase: "Purchases",
  expense: "Expenses",
  payroll: "Payroll",
}

const OUT = new Set<string>(MONEY_OUT_SOURCES)
export const isMoneyOut = (s: MoneySource) => OUT.has(s)

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type MoneyInput = {
  orgId: string
  amountCents: number
  currency: string
  source: MoneySource
  refType: string
  refId: string
  customerId?: string | null
  memo?: string | null
  collectionMethod?: "cash" | "card" | "other"
  priorCents?: number
  createdBy?: string | null
}

/**
 * Records money moving. Money in is positive (a refund of it is negative);
 * money out (purchases, expenses, payroll) is negative (money coming back
 * is positive). Call it inside the same transaction as the record it comes
 * from, so the two can never disagree. Zero amounts are skipped.
 */
export async function recordMoney(t: Tx | typeof db, m: MoneyInput) {
  if (!Number.isInteger(m.amountCents)) throw new Error("ledger amounts are whole cents")
  if (m.amountCents === 0) return null
  const [row] = await t
    .insert(moneyEntry)
    .values({
      orgId: m.orgId,
      amountCents: m.amountCents,
      currency: m.currency,
      source: m.source,
      refType: m.refType,
      refId: m.refId,
      customerId: m.customerId ?? null,
      memo: m.memo ?? null,
      collectionMethod: m.collectionMethod,
      priorCents: m.priorCents,
      createdBy: m.createdBy ?? null,
    })
    .returning()
  return row ?? null
}

// Resolve the local date once, then count calendar days rather than 24-hour
// intervals. DST transitions must not omit a date or repeat its entries.
type FlowOptions = { days?: number; timeZone?: string; sources?: MoneySource[]; now?: Date }

/**
 * Money in per day for the last `days` days in the business's time zone,
 * split by where it came from. One series per currency.
 */
export async function moneyByDay(orgId: string, opts: FlowOptions = {}) {
  const days = Math.min(Math.max(opts.days ?? 14, 1), 366)
  const tz = opts.timeZone ?? "UTC"
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, dateStyle: "short" }).format(
    opts.now ?? new Date(),
  )
  const midnight = Date.parse(today + "T00:00:00Z")
  const dateAt = (offset: number) =>
    new Date(midnight + offset * 86_400_000).toISOString().slice(0, 10)
  const from = dateAt(1 - days)
  const until = dateAt(1)
  const local = sql<string>`to_char(${moneyEntry.occurredAt} at time zone ${tz}, 'YYYY-MM-DD')`
  const rows = await db
    .select({
      day: local,
      currency: moneyEntry.currency,
      source: moneyEntry.source,
      cents: sql<number>`sum(${moneyEntry.amountCents})::bigint`.mapWith(Number),
    })
    .from(moneyEntry)
    .where(
      and(
        eq(moneyEntry.orgId, orgId),
        opts.sources ? inArray(moneyEntry.source, opts.sources) : undefined,
        sql`${moneyEntry.occurredAt} < ((${until})::date)::timestamp at time zone ${tz}`,
        sql`${moneyEntry.occurredAt} >= ((${from})::date)::timestamp at time zone ${tz}`,
      ),
    )
    // By position: the day expression has its own parameters, so naming it again would not match.
    .groupBy(sql`1`, sql`2`, sql`3`)
  const dayList = Array.from({ length: days }, (_, i) => dateAt(i + 1 - days))
  const currencies = [...new Set(rows.map((r) => r.currency))].sort()
  return currencies.map((currency) => ({
    currency,
    days: dayList.map((day) => {
      const bySource = Object.fromEntries(MONEY_SOURCES.map((s) => [s, 0])) as Record<
        MoneySource,
        number
      >
      for (const r of rows)
        if (r.day === day && r.currency === currency) bySource[r.source] += r.cents
      return { day, total: MONEY_SOURCES.reduce((n, s) => n + bySource[s], 0), bySource }
    }),
  }))
}

/** Everything a customer has paid, by source and currency, plus their latest entries. */
export async function customerMoney(orgId: string, customerId: string) {
  const [totals, recent] = await Promise.all([
    db
      .select({
        currency: moneyEntry.currency,
        source: moneyEntry.source,
        cents: sql<number>`sum(${moneyEntry.amountCents})::bigint`.mapWith(Number),
      })
      .from(moneyEntry)
      .where(and(eq(moneyEntry.orgId, orgId), eq(moneyEntry.customerId, customerId)))
      .groupBy(moneyEntry.currency, moneyEntry.source),
    db
      .select()
      .from(moneyEntry)
      .where(and(eq(moneyEntry.orgId, orgId), eq(moneyEntry.customerId, customerId)))
      .orderBy(desc(moneyEntry.occurredAt))
      .limit(10),
  ])
  const currencies = [...new Set(totals.map((t) => t.currency))].sort()
  return {
    totals: currencies.map((currency) => {
      const bySource = Object.fromEntries(MONEY_SOURCES.map((s) => [s, 0])) as Record<
        MoneySource,
        number
      >
      for (const t of totals) if (t.currency === currency) bySource[t.source] += t.cents
      return { currency, total: MONEY_SOURCES.reduce((n, s) => n + bySource[s], 0), bySource }
    }),
    recent,
  }
}

/** Entries for one record, e.g. every movement for a sale. */
export async function entriesFor(orgId: string, refType: string, refId: string) {
  return db
    .select()
    .from(moneyEntry)
    .where(
      and(
        eq(moneyEntry.orgId, orgId),
        eq(moneyEntry.refType, refType),
        eq(moneyEntry.refId, refId),
      ),
    )
    .orderBy(desc(moneyEntry.occurredAt))
}

/**
 * Money in, money out and what's left (net) per day for the last `days`
 * days, one series per currency. Money out is reported as a positive
 * number. Built on `moneyByDay`, so the split by source is there too.
 */
export async function moneyFlow(orgId: string, opts: FlowOptions = {}) {
  const series = await moneyByDay(orgId, opts)
  return series.map((s) => {
    const days = s.days.map((d) => {
      const inCents = MONEY_IN_SOURCES.reduce((n, k) => n + d.bySource[k], 0)
      const outCents = MONEY_OUT_SOURCES.reduce((n, k) => n - d.bySource[k], 0)
      return { day: d.day, inCents, outCents, netCents: inCents - outCents, bySource: d.bySource }
    })
    const sum = (k: "inCents" | "outCents" | "netCents") => days.reduce((n, d) => n + d[k], 0)
    return {
      currency: s.currency,
      days,
      totals: { inCents: sum("inCents"), outCents: sum("outCents"), netCents: sum("netCents") },
    }
  })
}
