import "server-only"
import { db } from "@templates/db"
import { businessMaintenance, organization } from "@templates/db/schema"
import { scopedAccess } from "@templates/db/scope"
import { eq, type SQL, sql } from "drizzle-orm"
import { cache } from "react"
import { contactAccess, overview } from "./contacts"
import { deskAccess } from "./desk-access"
import { schedulerStatus } from "./scheduler"

export const readWindow = cache(async (orgId: string) => {
  const [row] = await db
    .select({
      active: sql<boolean>`business_paused(${orgId})`,
      revision: businessMaintenance.revision,
      reason: businessMaintenance.reason,
      until: businessMaintenance.until,
      remaining: sql<number>`greatest(0,ceil(extract(epoch from (${businessMaintenance.until}-statement_timestamp()))*1000))::int`,
    })
    .from(businessMaintenance)
    .where(eq(businessMaintenance.orgId, orgId))
  return {
    active: row?.active ?? false,
    revision: row?.revision ?? null,
    reason: row?.active ? row.reason : "",
    until: row?.active ? row.until : null,
    remaining: row?.remaining ?? 0,
  }
})

export type Finding = { label: string; count: number; href: string }
async function count(query: SQL) {
  const [row] = await db.execute<{ n: number }>(query)
  return row!.n
}

export async function getMaintenance() {
  const ctx = await deskAccess()
  const { orgId, allowed, owner } = ctx
  if (!owner || !allowed.includes("/settings/maintenance")) return null
  const [state, [org], jobs, scope] = await Promise.all([
    readWindow(orgId),
    db.select({ name: organization.name }).from(organization).where(eq(organization.id, orgId)),
    schedulerStatus(),
    scopedAccess(ctx, "inventory.read"),
  ])
  if (!org) return null
  const health: Finding[] = []
  const checks: Finding[] = []
  if (allowed.includes("/settings/events"))
    health.push({
      label: "Failed or stalled event deliveries",
      href: "/settings/events",
      count: await count(sql`
 select count(*)::int n from business_event_delivery d join business_event e on e.id=d.event_id
 where e.org_id=${orgId} and (d.status='failed' or (d.status='running' and d.next_attempt_at<=now()))`),
    })
  if (allowed.includes("/settings/integrations"))
    health.push({
      label: "Failed or stalled app deliveries",
      href: "/settings/integrations",
      count: await count(sql`
 select count(*)::int n from integration_delivery d join connected_app a on a.id=d.app_id
 where a.org_id=${orgId} and a.revoked_at is null and (d.status='failed' or (d.status='running' and d.next_at<=now()))`),
    })
  if (allowed.includes("/contacts")) {
    const access = await contactAccess()
    const [directory, missing] = await Promise.all([
      overview(access),
      count(sql`
   select count(*)::int n from customer where org_id=${orgId}
   and ((is_customer and ${access.customers}) or (is_supplier and ${access.suppliers}))
   and nullif(trim(business_ref),'') is null`),
    ])
    checks.push(
      {
        label: "Possible duplicate contacts",
        count: directory.duplicates,
        href: "/contacts/duplicates",
      },
      { label: "Contacts without a reference", count: missing, href: "/contacts/all" },
    )
  }
  const stock = allowed.includes("/inventory"),
    catalog = allowed.includes("/pos/catalog")
  if (!scope.scoped && (stock || catalog)) {
    const [codes] = await db.execute<{ conflicts: number; missing: number }>(sql`
  with labels as (
   select id,lower(trim(unnest(array[sku,barcode]))) code from product where org_id=${orgId} and ${stock}
   union all select id,lower(trim(unnest(array[sku,barcode]))) from catalog_item where org_id=${orgId} and ${catalog}
  )
  select count(distinct l.code) filter(where c.code is not null and c.item_id is null)::int conflicts,
   count(distinct l.code) filter(where c.code is null or c.item_id<>l.id)::int missing
  from labels l left join item_claim c on c.org_id=${orgId} and c.code=l.code where nullif(l.code,'') is not null`)
    const href = stock ? "/inventory" : "/pos/catalog"
    checks.push(
      { label: "Conflicting SKUs or barcodes", count: codes!.conflicts, href },
      { label: "Missing or mismatched item code claims", count: codes!.missing, href },
    )
  }
  return {
    orgId,
    name: org.name,
    state,
    health,
    checks,
    jobs,
    canAudit: allowed.includes("/settings/audit-log"),
  }
}
