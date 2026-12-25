import "server-only"
import { formatStockQuantity, mulDivRound } from "@templates/core"
import { db } from "@templates/db"
import { approvalRequest } from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { sql } from "drizzle-orm"
import { z } from "zod"
import {
  type ProductionContext as Actor,
  conflict,
  type Db,
  isUuid,
  notFound,
  ProductionError,
  parse,
} from "./shared"

type Effort = {
  version: number
  qty: number
  minutes: number
  cents: number
  status: "approved" | "rejected" | "pending" | null
}
const effortQuery = sql`select e.version,e.qty::float8,e.minutes,e.cents::float8,
 (select a.status from approval_request a where a.org_id=w.org_id and a.doc_type='production_time'
 and a.doc_id=w.id and a.category=e.version::text and a.status<>'cancelled'
 order by a.created_at desc limit 1) status
 from production_effort(w.id) e`

export async function effortFor(t: Db, c: Actor, id: string) {
  const [row] =
    await t.execute<Effort>(sql`select e.* from work_order w cross join lateral (${effortQuery}) e
 where w.org_id=${c.orgId} and w.id=${id}`)
  return row
}

export async function requestEffort(c: Actor, id: string, version: number) {
  if (!isUuid(id)) throw notFound()
  return db.transaction(async (t) => {
    const [w] = await t.execute<{
      number: string
      currency: string
      unit: string
    }>(sql`select w.number,w.currency,p.unit from work_order w join product p on p.id=w.product_id
 where w.org_id=${c.orgId} and w.id=${id} and production_can(w.org_id,${c.user.id},'dispatch',w.location_id) for update of w`)
    if (!w || !(await getFeatures(c.orgId, t)).modules.production) throw notFound()
    const e = await effortFor(t, c, id)
    if (!e || e.version !== version || e.status === "approved" || e.status === "pending")
      throw conflict("The handoff changed. Refresh before requesting review.")
    if (
      !(
        await t.execute(
          sql`select id from production_effort_reviewers(${c.orgId},${id},${c.user.id}) limit 1`,
        )
      ).length
    )
      throw conflict(
        "Choose a reviewer with card time approval at this location who didn’t log time or request the review.",
      )
    const [req] = await t
      .insert(approvalRequest)
      .values({
        orgId: c.orgId,
        docType: "production_time",
        docId: id,
        category: String(version),
        title:
          `${w.number} · ${formatStockQuantity(e.qty)} ${w.unit} · ${e.minutes} active min`.slice(
            0,
            200,
          ),
        link: "/production/performance?order=" + id,
        amountCents: 0,
        currency: w.currency,
        requesterId: c.user.id,
        steps: [{ approverType: "role", approverRole: "assigned", approverUserId: null }],
      })
      .returning({ id: approvalRequest.id })
    if (!req) throw conflict("Refresh and try again.")
    await emit(t, {
      orgId: c.orgId,
      type: "approval.requested",
      payload: { requestId: req.id, docType: "production_time", docId: id },
      ref: { type: "approval_request", id: req.id },
      actorId: c.user.id,
    })
    return req.id
  })
}

const filters = z.strictObject({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  product: z.uuid().optional(),
  site: z.uuid().optional(),
  order: z.uuid().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
})
type Row = {
  id: string
  number: string
  product: string
  site: string
  productId: string
  siteId: string
  unit: string
  currency: string
  status: string
  released: string
  target: number
  accepted: number
  scrap: number
  held: number
  standard: number
  rework: number
  passed: number
  inspected: number
  seconds: number | null
  scheduled: number
  running: number
  dispatch: boolean
  can_cost: boolean
  estimate: number | null
  materials: number
  labour: number
  overhead: number
  repair: number
  receipts: number
  loss: number
  wip: number
  version: number | null
  qty: number
  minutes: number
  review: Effort["status"]
  segments:
    | { id: string; operation: string; name: string; started: string; stopped: string }[]
    | null
  approved_minutes: number | null
}
function statement(r: Row) {
  if (!r.can_cost) return null
  const total = r.materials + r.labour + r.overhead
  const scaled = r.estimate === null ? null : mulDivRound(r.estimate, r.accepted, r.target)
  return {
    estimate: r.estimate,
    scaled,
    volume: scaled === null || r.estimate === null ? null : scaled - r.estimate,
    variance: scaled === null ? null : total - r.wip - scaled,
    materials: r.materials,
    labour: r.labour,
    overhead: r.overhead,
    rework: r.repair,
    total,
    accepted: r.receipts,
    loss: r.loss,
    wip: r.wip,
    difference: total - r.receipts - r.loss - r.wip,
  }
}

export async function productionReport(c: Actor, input: z.input<typeof filters> = {}) {
  const f = parse(filters, input)
  if (!(await getFeatures(c.orgId)).modules.production) throw notFound()
  // Aggregate each stream separately: a split inspection must never multiply a receipt or a timer.
  const rows =
    await db.execute<Row>(sql`select w.id,w.number,p.name product,l.name site,p.unit,w.currency,w.status,
 w.product_id "productId",w.location_id "siteId",to_char(w.released_at at time zone 'UTC','YYYY-MM-DD') released,
 w.quantity_milli::float8 target,w.produced_milli::float8 accepted,w.scrap_milli::float8 scrap,w.held_milli::float8 held,
 w.standard_minutes standard,w.estimate_cents::float8 estimate,w.material_cost_cents::float8 materials,
 w.labour_cost_cents::float8 labour,w.overhead_cost_cents::float8 overhead,
 production_can(w.org_id,${c.user.id},'cost',w.location_id) can_cost,
 production_can(w.org_id,${c.user.id},'dispatch',w.location_id) dispatch,
 (w.material_cost_cents-w.absorbed_material_cents+q.open_cost)::float8 wip,
 (direct.receipts+q.receipts)::float8 receipts,(direct.loss+q.loss)::float8 loss,direct.approved_minutes,
 q.rework,q.repair,q.passed,q.inspected,timers.seconds,slots.scheduled,slots.running,
 e.version,e.qty,e.minutes,e.status review,
 case when ${!!f.order} and e.version is not null and
 (production_can(w.org_id,${c.user.id},'dispatch',w.location_id) or production_can(w.org_id,${c.user.id},'approve_time',w.location_id))
 then (select jsonb_agg(jsonb_build_object('id',s.id,'operation',s.operation,'name',s.name,
 'started',to_char(s.started at time zone 'UTC','YYYY-MM-DD HH24:MI:SS'),
 'stopped',to_char(s.stopped at time zone 'UTC','YYYY-MM-DD HH24:MI:SS')) order by s.n)
 from (select t.*,k.operation,u.name,row_number() over(order by t.stopped,t.id) n
 from production_card k join production_time t on t.card_id=k.id left join "user" u on u.id=t.operator_id
 where k.work_order_id=w.id) s
 where s.n>coalesce((select max(effort_version) from work_order_completion where work_order_id=w.id),0)) end segments
 from work_order w join product p on p.id=w.product_id join location l on l.id=w.location_id
 cross join lateral (
 select coalesce(sum(x.cost) filter(where x.quantity_milli>0 and not x.held),0) receipts,
 coalesce(sum(x.cost) filter(where x.quantity_milli=0 and not x.held),0) loss,
 sum(x.labour_minutes) filter(where x.effort_version is not null)::float8 approved_minutes
 from (select b.*,b.material_cost_cents+b.labour_cost_cents+b.overhead_cost_cents cost,
 exists(select from production_quality_event h where h.completion_id=b.id and h.kind='hold') held
 from work_order_completion b where b.work_order_id=w.id) x
 ) direct
 cross join lateral (
 select coalesce(sum(a.balance_cents) filter(where a.kind not in ('receive','dispose')),0) open_cost,
 coalesce(sum(a.cost_cents) filter(where a.kind='receive'),0) receipts,
 coalesce(sum(a.cost_cents) filter(where a.kind='dispose'),0) loss,
 coalesce(sum(a.extra_cents),0)::float8 repair,
 coalesce(sum(a.quantity_milli) filter(where a.kind='rework'),0)::float8 rework,
 coalesce(sum(a.quantity_milli) filter(where parent.kind='hold' and a.kind='pass'),0)::float8 passed,
 coalesce(sum(a.quantity_milli) filter(where parent.kind='hold' and a.kind in ('pass','reject','rework')),0)::float8 inspected
 from work_order_completion b join quality_balance a on a.completion_id=b.id
 left join production_quality_event parent on parent.id=a.source_id where b.work_order_id=w.id
 ) q
 cross join lateral (select sum(extract(epoch from t.stopped-t.started))::float8 seconds
 from production_card k join production_time t on t.card_id=k.id where k.work_order_id=w.id) timers
 cross join lateral (
 select coalesce(sum(extract(epoch from s.finish-s.begin_at)),0)::float8 scheduled,
 coalesce(sum((select sum(extract(epoch from least(t.stopped,s.finish)-greatest(t.started,s.begin_at)))
 from production_time t where t.card_id=s.card_id and t.stopped>s.begin_at and t.started<s.finish)),0)::float8 running
 from (select a.card_id,greatest(a.starts,a.created_at) begin_at,least(a.ends,a.released,now()) finish
 from production_card k join production_slot a on a.card_id=k.id where k.work_order_id=w.id) s where s.finish>s.begin_at
 ) slots
 left join lateral (${effortQuery}) e on true
 where w.org_id=${c.orgId} and w.released_at is not null and production_can(w.org_id,${c.user.id},'read',w.location_id)
 ${f.from ? sql`and w.released_at >= (${f.from}::date::timestamp at time zone 'UTC')` : sql``}
 ${f.to ? sql`and w.released_at < ((${f.to}::date+1)::timestamp at time zone 'UTC')` : sql``}
 ${f.order ? sql`and w.id=${f.order}` : sql``}
 ${f.site ? sql`and w.location_id=${f.site}` : sql``}
 ${f.product ? sql`and w.product_id=${f.product}` : sql``}
 ${f.currency ? sql`and w.currency=${f.currency}` : sql``}
 order by w.released_at desc,w.id`)
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    site: r.site,
    product: r.product,
    siteId: r.siteId,
    productId: r.productId,
    unit: r.unit,
    currency: r.currency,
    status: r.status,
    released: r.released,
    target: r.target,
    accepted: r.accepted,
    scrap: r.scrap,
    held: r.held,
    rework: r.rework,
    activeSeconds: r.seconds,
    approvedMinutes: r.approved_minutes,
    yieldPercent: r.inspected ? (100 * r.passed) / r.inspected : null,
    efficiency:
      r.seconds && r.standard ? (6000 * r.standard * r.accepted) / r.target / r.seconds : null,
    utilization: r.scheduled && r.seconds !== null ? (100 * r.running) / r.scheduled : null,
    cost: statement(r),
    effort:
      r.version === null
        ? null
        : {
            version: r.version,
            qty: r.qty,
            minutes: r.minutes,
            status: r.review,
            dispatch: r.dispatch,
            segments: r.segments,
          },
  }))
}

export async function productionAttendance(c: Actor, id: string) {
  if (!isUuid(id)) throw notFound()
  const { modules } = await getFeatures(c.orgId)
  if (!modules.production || !modules.hr) throw notFound()
  const access =
    await db.execute(sql`select from work_order w join member m on m.organization_id=w.org_id
 cross join lateral regexp_split_to_table(m.role,'[[:space:]]*,[[:space:]]*') r
 where w.id=${id} and w.org_id=${c.orgId} and m.user_id=${c.user.id}
 and production_can(w.org_id,m.user_id,'read',w.location_id)
 and (r in ('owner','admin') or exists(select from organization_role cr where cr.organization_id=w.org_id
 and cr.role=r and cr.permission::jsonb->'hr' ? 'read'))`)
  if (!access.length) throw notFound()
  // Merge overlapping attendance intervals before intersecting with card time.
  return Array.from(
    await db.execute<{
      name: string
      activeSeconds: number
      coveredSeconds: number | null
      approvedSeconds: number | null
      approvedCoveredSeconds: number | null
    }>(sql`
 with segments as (select t.*,row_number() over(order by t.stopped,t.id) n
 from production_card k join production_time t on t.card_id=k.id
 where k.org_id=${c.orgId} and k.work_order_id=${id} and t.stopped is not null)
 , coverage as (
 select s.operator_id,extract(epoch from s.stopped-s.started) seconds,
 s.n<=(select max(effort_version) from work_order_completion where work_order_id=${id}) approved,
 case when a.spans is not null then coalesce((select sum(extract(epoch from upper(span)-lower(span)))
 from unnest(a.spans * tstzmultirange(tstzrange(s.started,s.stopped,'[)'))) span),0) end covered
 from segments s
 cross join lateral (select range_agg(tstzrange(t.clock_in,t.clock_out,'[)')) spans from employee e join time_entry t
 on t.employee_id=e.id and t.org_id=e.org_id where e.org_id=s.org_id and e.user_id=s.operator_id and t.clock_out is not null) a
 )
 select u.name,sum(seconds)::float8 "activeSeconds",sum(covered)::float8 "coveredSeconds",
 sum(seconds) filter(where approved)::float8 "approvedSeconds",
 sum(covered) filter(where approved)::float8 "approvedCoveredSeconds"
 from coverage join "user" u on u.id=operator_id group by u.id,u.name order by u.name`),
  )
}

export async function reportOptions(c: Actor) {
  if (!(await getFeatures(c.orgId)).modules.production) throw notFound()
  return Array.from(
    await db.execute<{
      id: string
      number: string
      site: string
      siteId: string
      product: string
      productId: string
      currency: string
    }>(sql`
 select w.id,w.number,l.name site,l.id "siteId",p.name product,p.id "productId",w.currency
 from work_order w join location l on l.id=w.location_id join product p on p.id=w.product_id
 where w.org_id=${c.orgId} and w.released_at is not null and production_can(w.org_id,${c.user.id},'read',w.location_id)
 order by w.released_at desc,w.id`),
  )
}
