import "server-only"
import { can } from "@templates/auth/guards"
import { addDays, today } from "@templates/core"
import { db } from "@templates/db"
import { scopedAccess } from "@templates/db/scope"
import type { DateRange } from "@templates/reports"
import { sql } from "drizzle-orm"
import { deskAccess } from "./desk-access"

// The dashboard, downloads and workflow link share the same access boundary.
export async function canViewPosPerformance(desk: Awaited<ReturnType<typeof deskAccess>>) {
  return (
    desk.features.modules.pos &&
    desk.features.automation.posJournal &&
    desk.allowed.includes("/pos/sales") &&
    (await can({ finance: ["read"] })) &&
    !(await scopedAccess(desk, "pos.read")).scoped
  )
}

export async function posPerformance(range: DateRange) {
  const desk = await deskAccess()
  if (!(await canViewPosPerformance(desk))) return null
  const { orgId, features } = desk
  const timeZone = features.business.timeZone
  const to = today(timeZone)
  const from = addDays(to, 1 - range.days)
  const [activation] = await db.execute<{ day: string }>(sql`
    select (started_at at time zone ${timeZone})::date::text as day
    from pos_journal_start where org_id = ${orgId}`)
  if (!activation) throw new Error("Missing POS journal activation")

  // All posted sales include services. Only tracked goods have a cost basis.
  // Flag source documents skipped during a pause, including pre-activation returns.
  const rows = await db.execute<{
    currency: string
    sales: string
    tracked: string
    tax: string
    cost: string
    goods: number
    missing: number
    skipped: number
    review: string | null
  }>(sql`
    with period as (
      select greatest(started_at, ${from}::date::timestamp at time zone ${timeZone}) as lo,
        (${to}::date + 1)::timestamp at time zone ${timeZone} as hi
      from pos_journal_start where org_id = ${orgId}
    ), activity as (
      select j.currency, j.sale_id, l.account, l.amount_cents, l.missing_cost,
        s.product_id is not null as goods
      from pos_journal j join pos_journal_line l on l.journal_id = j.id
        left join pos_sale_line s on s.id = l.sale_line_id
        cross join period p
      where j.org_id = ${orgId} and j.posted_at >= p.lo and j.posted_at < p.hi
      union all
      select s.currency, s.id, 'skipped', 0, false, false
      from pos_sale s cross join period p
      where s.org_id = ${orgId} and s.created_at >= p.lo and s.created_at < p.hi
        and not exists (select from pos_journal j where j.sale_id = s.id and j.refund_id is null)
      union all
      select s.currency, s.id, 'skipped', 0, false, false
      from pos_refund r join pos_sale s on s.id = r.sale_id cross join period p
      where r.org_id = ${orgId} and r.created_at >= p.lo and r.created_at < p.hi
        and not exists (select from pos_journal j where j.refund_id = r.id)
    )
    select currency,
      -coalesce(sum(amount_cents) filter(where account='sales'),0) as sales,
      -coalesce(sum(amount_cents) filter(where account='sales' and goods),0) as tracked,
      -coalesce(sum(amount_cents) filter(where account='tax'),0) as tax,
      coalesce(sum(amount_cents) filter(where account='cogs'),0) as cost,
      count(*) filter(where account='sales' and goods)::int as goods,
      count(*) filter(where missing_cost)::int as missing,
      count(*) filter(where account='skipped')::int as skipped,
      min(sale_id::text) filter(where missing_cost or account='skipped') as review
    from activity group by currency order by currency`)
  return {
    started: activation.day,
    timeZone,
    from,
    to,
    totals: rows.map((row) => ({
      currency: row.currency,
      netSales: Number(row.sales),
      tax: Number(row.tax),
      trackedSales: Number(row.tracked),
      knownCost: Number(row.cost),
      grossProfit:
        row.goods && !row.missing && !row.skipped ? Number(row.tracked) - Number(row.cost) : null,
      missing: row.missing,
      skipped: row.skipped,
      review: row.review,
    })),
  }
}
