import "server-only"
import { db } from "@templates/db"
import { sql } from "drizzle-orm"

export type ServiceSource = "booking" | "membership"

type Charge = {
  ref_id: string
  parent_id: string
  period_start: string | null
  customer_name: string
  currency: string
  total_cents: string
  paid_cents: string
  created_at: string
  receipts: { cents: number; method: string; at: string }[]
}

// The queue only needs open balances. On detail pages also show settled
// charges with their receipts, including periods before the latest renewal.
export async function serviceBalances(orgId: string, source: ServiceSource, parentId?: string) {
  const rows = await db.execute<Charge>(sql`
    SELECT b.*, ${
      parentId
        ? sql`(
      SELECT coalesce(json_agg(json_build_object('cents',amount_cents,'method',collection_method,'at',occurred_at)
        ORDER BY prior_cents), '[]'::json)
      FROM money_entry e WHERE (e.org_id,e.source,e.ref_type,e.ref_id)=(b.org_id,b.source,b.ref_type,b.ref_id)
    )`
        : sql`'[]'::json`
    } AS receipts
    FROM service_balance b
    WHERE b.org_id=${orgId} AND b.source=${source} AND b.paid_via='later'
      AND ${parentId ? sql`parent_id=${parentId}` : sql`paid_cents<total_cents`}
    ORDER BY b.created_at, b.ref_id
  `)
  return rows.map((r) => ({
    orgId,
    source,
    refId: r.ref_id,
    parentId: r.parent_id,
    customer: r.customer_name,
    currency: r.currency,
    totalCents: Number(r.total_cents),
    paidCents: Number(r.paid_cents),
    dueCents: Number(r.total_cents) - Number(r.paid_cents),
    receipts: r.receipts,
    periodStart: r.period_start,
    date: new Date(r.created_at).toISOString(),
  }))
}

export type ServiceBalance = Awaited<ReturnType<typeof serviceBalances>>[number]
