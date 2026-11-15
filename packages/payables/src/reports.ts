import "server-only"

import { db } from "@templates/db"
import { customer, supplierBill } from "@templates/db/schema"
import { and, asc, eq, inArray, sql } from "drizzle-orm"

import { AGING_BUCKETS, addDays, agingBucket, due, OWED } from "./definitions"

type Bucket = (typeof AGING_BUCKETS)[number]

/**
 * What the business owes suppliers: per currency, by how late (aging), plus
 * what's due in the next week and what's waiting on someone.
 */
export async function payablesSummary(orgId: string, today: string) {
  const [owed, counts] = await Promise.all([
    db
      .select({ b: supplierBill, supplierName: customer.name })
      .from(supplierBill)
      .innerJoin(customer, eq(customer.id, supplierBill.supplierId))
      .where(and(eq(supplierBill.orgId, orgId), inArray(supplierBill.status, OWED)))
      .orderBy(asc(supplierBill.dueDate)),
    db
      .select({ status: supplierBill.status, n: sql<number>`count(*)::int`.mapWith(Number) })
      .from(supplierBill)
      .where(eq(supplierBill.orgId, orgId))
      .groupBy(supplierBill.status),
  ])
  const currencies = [...new Set(owed.map((o) => o.b.currency))].sort()
  const aging = currencies.map((currency) => {
    const buckets = Object.fromEntries(AGING_BUCKETS.map((k) => [k, 0])) as Record<Bucket, number>
    for (const { b } of owed)
      if (b.currency === currency) buckets[agingBucket(b.dueDate, today)] += due(b)
    return { currency, buckets, total: AGING_BUCKETS.reduce((n, k) => n + buckets[k], 0) }
  })
  const weekEnd = addDays(today, 7)
  const n = (s: string) => counts.find((c) => c.status === s)?.n ?? 0
  // Per supplier, what's owed (largest first).
  const bySupplier = new Map<
    string,
    { supplierId: string; name: string; currency: string; cents: number }
  >()
  for (const { b, supplierName } of owed) {
    const key = `${b.supplierId}:${b.currency}`
    const cur = bySupplier.get(key) ?? {
      supplierId: b.supplierId,
      name: supplierName,
      currency: b.currency,
      cents: 0,
    }
    cur.cents += due(b)
    bySupplier.set(key, cur)
  }
  return {
    aging,
    dueSoon: owed
      .filter(({ b }) => b.dueDate <= weekEnd)
      .map(({ b, supplierName }) => ({
        ...b,
        supplierName,
        dueCents: due(b),
        late: b.dueDate < today,
      })),
    bySupplier: [...bySupplier.values()].sort((a, b) => b.cents - a.cents),
    onHold: n("on_hold"),
    waitingApproval: n("pending_approval"),
    drafts: n("draft"),
  }
}

/** What's owed to one supplier, per currency. */
export async function supplierBalance(orgId: string, supplierId: string) {
  const rows = await db
    .select()
    .from(supplierBill)
    .where(
      and(
        eq(supplierBill.orgId, orgId),
        eq(supplierBill.supplierId, supplierId),
        inArray(supplierBill.status, OWED),
      ),
    )
  const out = new Map<string, number>()
  for (const b of rows) out.set(b.currency, (out.get(b.currency) ?? 0) + due(b))
  return [...out].map(([currency, cents]) => ({ currency, cents }))
}
