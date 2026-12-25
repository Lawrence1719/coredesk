import "server-only"
import { db, TABLE_PAGE_SIZE, tableOrder } from "@templates/db"
import { type Address, formatAddress } from "@templates/db/address"
import { auditLog, contactLink } from "@templates/db/schema"
import { getFeatures, isOrgOwner } from "@templates/features"
import { supplierBalance } from "@templates/payables"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { deskAccess } from "./desk-access"

export async function contactAccess() {
  const { orgId, user, allowed, owner } = await deskAccess()
  return {
    orgId,
    user,
    allowed,
    customers: allowed.includes("/customers"),
    suppliers: allowed.includes("/purchasing"),
    owner,
  }
}
type Access = Awaited<ReturnType<typeof contactAccess>>
export const directoryViews = [
  "all",
  "customers",
  "suppliers",
  "companies",
  "people",
  "addresses",
  "directory",
  "duplicates",
] as const
export type View = (typeof directoryViews)[number]
type Filters = Record<string, string | undefined>

// Scope first. When only one side of a link is visible, it stands alone.
// Neither search nor aggregate counts can reveal the hidden primary.
function visible(a: Access) {
  return sql`with visible as (
 select c.id,c.name,c.kind,c.email,c.phone,c.business_ref as code,c.address,c.address_book,
 c.updated_at::text as version, c.is_customer and ${a.customers} as buyer,
 c.is_supplier and ${a.suppliers} as vendor,
 case when c.is_customer and ${a.customers} then c.tags else '{}'::text[] end tags
 from customer c where c.org_id=${a.orgId} and
 ((c.is_customer and ${a.customers}) or (c.is_supplier and ${a.suppliers}))
 ), records as (
 select v.*,coalesce(p.id,v.id) as root from visible v
 left join contact_link l on l.org_id=${a.orgId} and l.source_id=v.id
 left join visible p on p.id=l.primary_id
 ), representatives as (
 select c.*,r.root from customer_contact c join records r on r.id=c.customer_id and r.buyer where c.org_id=${a.orgId}
 ), addresses as (
 select r.*,b.entry,b.n from records r cross join lateral jsonb_array_elements(
 case when jsonb_array_length(r.address_book)>0 then r.address_book
 when nullif(trim(r.address),'') is not null then jsonb_build_array(jsonb_build_object('kind','Business','street',r.address,'billing',true,'shipping',true))
 else '[]'::jsonb end) with ordinality b(entry,n)
 ), profiles as (
 select r.*,g.has_customer,g.has_supplier,g.originals from records r join
 (select root,bool_or(buyer) has_customer,bool_or(vendor) has_supplier,count(*)::int originals from records group by root) g on r.id=g.root
 )`
}
const matches = sql`, keys as (
 select id,k.reason,k.val from profiles cross join lateral(values
 ('Email',lower(trim(email))),('Phone',regexp_replace(phone,'[^0-9]','','g')),('Name',lower(trim(regexp_replace(name,'[[:space:]]+',' ','g'))))
 ) k(reason,val) where nullif(k.val,'') is not null and (k.reason<>'Phone' or length(k.val)>=7)
 ), candidate as (
 select id,reason,first_value(id) over(partition by reason,val order by id) other from keys
 ), pairs as (
 select id,other,string_agg(reason,', ' order by reason) reason from candidate where id<>other group by id,other
 )`
export async function overview(a: Access) {
  const [result] = await db.execute<{
    total: number
    customers: number
    suppliers: number
    companies: number
    people: number
    addresses: number
    duplicates: number
  }>(sql`${visible(a)} ${matches}
 select count(*)::int total,count(*) filter(where has_customer)::int customers,count(*) filter(where has_supplier)::int suppliers,
 count(*) filter(where kind='company')::int companies,
 (count(*) filter(where kind='person')+(select count(*) from representatives))::int people,
 (select count(*)::int from addresses) addresses,(select count(*)::int from pairs) duplicates from profiles`)
  return result!
}
export async function contactTags(a: Access) {
  return db.execute<{ label: string; n: number }>(
    sql`${visible(a)} select label,count(distinct root)::int n from records cross join lateral unnest(tags) label group by label order by label`,
  )
}
type Entry = {
  id: string
  root: string
  key: string
  name: string
  kind: string
  code: string | null
  email: string | null
  phone: string | null
  buyer: boolean
  vendor: boolean
  originals: number
  version: string
  related: string | null
  entry: Address | null
  reason: string | null
  matchId: string | null
  matchVersion: string | null
  matchEmail: string | null
  matchPhone: string | null
  matchCode: string | null
  matchOriginals: number | null
  total: number
}
export function addressText(entry: Address) {
  return entry.extra === undefined ? entry.street : formatAddress(entry)
}
export function roles(r: { buyer: boolean; vendor: boolean }) {
  return [r.buyer && "Customer", r.vendor && "Supplier"].filter(Boolean).join(" · ")
}
export async function directory(a: Access, view: View, f: Filters, exportIds?: string[] | true) {
  const page = Math.max(1, Math.min(10000, Math.floor(Number(f.page)) || 1))
  const query = f.q?.trim().slice(0, 100)
  const term = query ? "%" + query.replace(/[\\%_]/g, (c) => "\\" + c) + "%" : null
  const search = term
    ? sql`(concat_ws(' ',d.name,d.code,d.email,d.phone,d.related,d.entry->>'kind',d.entry->>'street',d.entry->>'extra',d.entry->>'district',d.entry->>'city',d.entry->>'province',d.entry->>'region',d.entry->>'country',d.entry->>'postal',d."matchEmail",d."matchPhone",d."matchCode") ilike ${term}
 or exists(select from records r where r.root=d.root and concat_ws(' ',r.name,r.email,r.phone,r.code) ilike ${term})
 or exists(select from representatives c where c.root=d.root and (${view !== "people"} or c.id=d.id) and concat_ws(' ',c.name,c.email,c.phone,c.title) ilike ${term}))`
    : undefined
  const where = and(
    search,
    view === "customers"
      ? sql`d.buyer`
      : view === "suppliers"
        ? sql`d.vendor`
        : view === "companies"
          ? sql`d.kind='company'`
          : view === "people"
            ? sql`d.kind='person'`
            : undefined,
    f.tag
      ? sql`exists(select from records r where r.root=d.root and ${f.tag.slice(0, 30)}=any(r.tags))`
      : undefined,
    f.type ? sql`d.entry->>'kind'=${f.type}` : undefined,
    f.use === "billing" || f.use === "shipping" ? sql`(d.entry->>${f.use})::boolean` : undefined,
    Array.isArray(exportIds)
      ? sql`d.id in (${sql.join(
          exportIds.map((id) => sql`${id}::uuid`),
          sql`,`,
        )})`
      : undefined,
  )
  const order = tableOrder(
    f.sort,
    { name: sql`lower(d.name)`, code: sql`d.code`, email: sql`d.email` },
    sql`lower(d.name)`,
    sql`d.key`,
  )
  const base = sql`select p.id,p.root,p.id::text key,p.name,p.kind,p.code,p.email,p.phone,p.has_customer buyer,p.has_supplier vendor,p.originals,p.version,
 null::text related,null::jsonb entry,null::text reason,null::uuid "matchId",null::text "matchVersion",null::text "matchEmail",null::text "matchPhone",null::text "matchCode",null::int "matchOriginals" from profiles p`
  const source =
    view === "addresses"
      ? sql`select r.id,r.root,r.id::text||':'||r.n key,r.name,r.kind,r.code,r.email,r.phone,r.buyer,r.vendor,1 originals,r.version,
 null::text related,r.entry,null::text reason,null::uuid "matchId",null::text "matchVersion",null::text "matchEmail",null::text "matchPhone",null::text "matchCode",null::int "matchOriginals" from addresses r`
      : view === "duplicates"
        ? sql`select p.id,p.root,p.id::text||':'||m.id key,p.name,p.kind,p.code,p.email,p.phone,p.has_customer buyer,p.has_supplier vendor,p.originals,p.version,
 m.name related,null::jsonb entry,b.reason,m.id "matchId",m.version "matchVersion",m.email "matchEmail",m.phone "matchPhone",m.code "matchCode",m.originals "matchOriginals" from pairs b join profiles p on p.id=b.id join profiles m on m.id=b.other`
        : view === "people"
          ? sql`${base} union all select c.id,c.root,c.id::text,concat_ws(' ',c.salutation,c.name),'person',r.code,c.email,c.phone,true,false,1,r.version,
 concat_ws(' · ',r.name,c.title),null,null,null,null,null,null,null,null from representatives c join records r on r.id=c.customer_id`
          : base
  const rows =
    await db.execute<Entry>(sql`${visible(a)} ${view === "duplicates" ? matches : sql``}, results as (${source})
 select d.*,count(*) over()::int total from results d where ${where ?? sql`true`} order by ${sql.join(order, sql`,`)}
 ${exportIds ? sql`` : sql`limit ${TABLE_PAGE_SIZE} offset ${(page - 1) * TABLE_PAGE_SIZE}`}`)
  return { rows, total: rows[0]?.total ?? 0, page, pageSize: TABLE_PAGE_SIZE }
}

type Original = {
  id: string
  root: string
  name: string
  code: string | null
  email: string | null
  phone: string | null
  buyer: boolean
  vendor: boolean
  address: string | null
  address_book: Address[] | null
  tags: string[]
  version: string
}
type Event = {
  at: string
  label: string
  detail: string
  href: string
  cents: string | null
  currency: string | null
}
export async function contactProfile(a: Access, id: string) {
  if (!z.uuid().safeParse(id).success) return null
  const scope = sql`${visible(a)}, selected as (select * from records where root=(select root from records where id=${id}))`
  const records = await db.execute<Original>(
    sql`${scope} select * from selected order by (id=root) desc,name`,
  )
  const primary = records[0]
  if (!primary) return null
  const people = await db.execute<{
    id: string
    name: string
    title: string | null
    phone: string | null
    email: string | null
    customer_id: string
    is_primary: boolean
  }>(sql`${scope}
 select c.id,concat_ws(' ',c.salutation,c.name) name,c.title,c.phone,c.email,c.customer_id,c.is_primary from representatives c join selected s on s.id=c.customer_id order by c.is_primary desc,c.name`)
  const events = [
    sql`select c.occurred_at at,c.kind label,c.body detail,'/customers/'||s.id href,null::bigint cents,null::text currency from crm_activity c join selected s on s.id=c.customer_id and s.buyer where c.org_id=${a.orgId} and (c.deal_id is null or ${a.allowed.includes("/deals")})`,
  ]
  if (a.allowed.includes("/orders"))
    events.push(
      sql`select o.created_at,'Sales order',o.number||' · '||o.status,'/orders/'||o.id,o.total_cents,o.currency from sales_order o join selected s on s.id=o.customer_id and s.buyer where o.org_id=${a.orgId}`,
    )
  if (a.allowed.includes("/purchasing/orders"))
    events.push(
      sql`select o.created_at,'Purchase order',o.number||' · '||o.status,'/purchasing/orders/'||o.id,o.total_cents,o.currency from purchase_order o join selected s on s.id=o.supplier_id and s.vendor where o.org_id=${a.orgId}`,
    )
  if (a.allowed.includes("/invoices"))
    events.push(
      sql`select i.created_at,i.kind,concat_ws(' · ',i.number,i.status),'/invoices/'||i.id,i.total_cents,i.currency from invoice i join selected s on s.id=i.customer_id and s.buyer where i.org_id=${a.orgId}`,
    )
  const timeline = await db.execute<Event>(
    sql`${scope} ${sql.join(events, sql` union all `)} order by 1 desc limit 40`,
  )
  const due = a.allowed.includes("/invoices")
    ? await db.execute<{ currency: string; cents: string }>(
        sql`${scope} select i.currency,sum(i.total_cents-i.amount_paid_cents) cents from invoice i join selected s on s.id=i.customer_id and s.buyer where i.org_id=${a.orgId} and i.kind='invoice' and i.status='sent' and i.amount_paid_cents<i.total_cents group by i.currency`,
      )
    : []
  const balances = a.allowed.includes("/payables/bills")
    ? (
        await Promise.all(
          records.filter((r) => r.vendor).map((r) => supplierBalance(a.orgId, r.id)),
        )
      ).flat()
    : []
  const byCurrency = new Map<string, number>()
  for (const { currency, cents } of balances)
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + cents)
  const owed = Array.from(byCurrency, ([currency, cents]) => ({ currency, cents }))
  return { primary, records, people, timeline, due, owed }
}

const decision = z.object({
  op: z.enum(["merge", "separate"]),
  sourceId: z.uuid(),
  primaryId: z.uuid(),
  sourceVersion: z.string().max(80),
  primaryVersion: z.string().max(80),
})
export async function decideLink(a: Access, raw: unknown) {
  const parsed = decision.safeParse(raw)
  if (!a.owner || !parsed.success) return false
  const { sourceId, primaryId, sourceVersion, primaryVersion, op } = parsed.data
  if (sourceId === primaryId) return false
  return db.transaction(async (tx) => {
    if (!(await isOrgOwner(a, tx))) return false
    const { modules } = await getFeatures(a.orgId, tx)
    const scope = {
      ...a,
      customers: a.customers && modules.crm,
      suppliers: a.suppliers && modules.purchasing,
    }
    const locked = await tx.execute<{
      id: string
      name: string
      version: string
    }>(sql`select id,name,updated_at::text version from customer where org_id=${a.orgId} and id in (${sourceId},${primaryId})
 and ((is_customer and ${scope.customers}) or (is_supplier and ${scope.suppliers})) order by id for update`)
    const source = locked.find((r) => r.id === sourceId),
      primary = locked.find((r) => r.id === primaryId)
    if (
      !source ||
      !primary ||
      source.version !== sourceVersion ||
      primary.version !== primaryVersion
    )
      return false
    if (op === "merge") {
      const [match] = await tx.execute(
        sql`${visible(scope)} ${matches} select from pairs where (id=${sourceId} and other=${primaryId}) or (id=${primaryId} and other=${sourceId})`,
      )
      if (!match) return false
      await tx
        .insert(contactLink)
        .values({ orgId: a.orgId, sourceId, primaryId, linkedBy: a.user.id })
    } else {
      const [removed] = await tx
        .delete(contactLink)
        .where(
          and(
            eq(contactLink.orgId, a.orgId),
            eq(contactLink.sourceId, sourceId),
            eq(contactLink.primaryId, primaryId),
          ),
        )
        .returning()
      if (!removed) return false
    }
    await tx.insert(auditLog).values({
      orgId: a.orgId,
      actorId: a.user.id,
      actorName: a.user.name,
      actorEmail: a.user.email,
      action: "directory." + op,
      targetType: "customer",
      targetId: primaryId,
      summary:
        (op === "merge" ? "Merged " : "Separated ") +
        source.name +
        (op === "merge" ? " into " : " from ") +
        primary.name +
        " in Contacts.",
    })
    return true
  })
}
