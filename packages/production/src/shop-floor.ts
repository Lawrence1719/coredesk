import "server-only"
import { formatStockQuantity, parseStockQuantity } from "@templates/core"
import { db } from "@templates/db"
import { approvalRequest, auditLog, type WorkOrder } from "@templates/db/schema"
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
  ownLocation,
  ProductionError,
  parse,
  type Tx,
} from "./shared"

const policySchema = z.strictObject({
  version: z.int().nonnegative(),
  preset: z.enum(["basic", "standard", "advanced"]),
  cards: z.boolean(),
  review: z.boolean(),
  equipment: z.boolean().default(false),
  materials: z.boolean().default(false),
  standard: z.string().trim().min(1).max(500).nullable().default(null),
})
export type ShopPolicy = z.infer<typeof policySchema>
type Ability = "read" | "work" | "dispatch" | "manage" | "write" | "complete"
const changed = () => conflict("This record changed. Refresh and try again.")
async function requireAccess(t: Db, c: Actor, right: Ability, site: string | null = null) {
  const [row] = await t.execute(
    sql`select production_can(${c.orgId},${c.user.id},${right},${site}) as ok`,
  )
  if (!row?.ok || !(await getFeatures(c.orgId, t)).modules.production)
    throw new ProductionError("You cannot do this in this business or location.", 403)
}
async function log(
  t: Tx,
  c: Actor,
  action: string,
  summary: string,
  type: string,
  id: string,
  metadata: Record<string, unknown> = {},
) {
  await t.insert(auditLog).values({
    orgId: c.orgId,
    actorId: c.user.id,
    actorName: c.user.name,
    actorEmail: c.user.email,
    action,
    summary,
    targetType: type,
    targetId: id,
    metadata,
  })
}
export async function shopPolicy(orgId: string, t: Db = db): Promise<ShopPolicy> {
  const [p] = await t.execute<ShopPolicy>(
    sql`select version,preset,cards,review,materials,standard,equipment from production_policy where org_id=${orgId} order by version desc limit 1`,
  )
  return (
    p ?? {
      version: 0,
      preset: "basic",
      cards: false,
      review: false,
      equipment: false,
      materials: false,
      standard: null,
    }
  )
}
export async function saveShopPolicy(c: Actor, input: z.input<typeof policySchema>) {
  const p = parse(policySchema, input)
  if (p.standard) p.materials = true
  if (p.equipment) p.cards = true
  await db.transaction(async (t) => {
    await requireAccess(t, c, "manage")
    if ((await shopPolicy(c.orgId, t)).version !== p.version) throw changed()
    const rows =
      await t.execute(sql`insert into production_policy(org_id,version,preset,cards,review,materials,standard,equipment,created_by)
 values(${c.orgId},${p.version + 1},${p.preset},${p.cards},${p.review},${p.materials},${p.standard},${p.equipment},${c.user.id}) on conflict do nothing returning version`)
    if (!rows.length) throw changed()
    await log(
      t,
      c,
      "production.configured",
      "Changed production settings for new drafts",
      "organization",
      c.orgId,
      p,
    )
  })
}
export async function shopSetup(c: Actor) {
  await requireAccess(db, c, "manage")
  const site = sql`retail_has(${c.orgId},${c.user.id},'inventory.move',location_id)`
  const [policy, locations, stations, recipes, routes] = await Promise.all([
    shopPolicy(c.orgId),
    db.execute<{ id: string; name: string }>(
      sql`select id,name from location where org_id=${c.orgId} and status='active' and retail_has(${c.orgId},${c.user.id},'inventory.move',id) order by name`,
    ),
    db.execute<{ id: string; name: string; location_id: string }>(
      sql`select id,name,location_id from production_station where org_id=${c.orgId} and ${site} order by name`,
    ),
    db.execute<{
      id: string
      name: string
      version: number
      operations: string[]
    }>(sql`select b.id,p.name,b.version,array_agg(o.name order by o.position,o.id) operations
 from bom b join product p on p.id=b.product_id join bom_operation o on o.bom_id=b.id
 where b.org_id=${c.orgId} and (b.active or exists(select from work_order w where w.bom_id=b.id and w.status='draft' and w.policy_version is not null and ${site}))
 group by b.id,p.name order by p.name,b.version desc`),
    db.execute<{ bom_id: string; location_id: string; version: number; stations: string[] }>(
      sql`select distinct on(bom_id,location_id) bom_id,location_id,version,stations from production_route where org_id=${c.orgId} and ${site} order by bom_id,location_id,version desc`,
    ),
  ])
  return {
    policy,
    locations: [...locations],
    stations: [...stations],
    recipes: [...recipes],
    routes: [...routes],
  }
}
export async function addStation(c: Actor, site: string, name: string) {
  const label = parse(z.string().trim().min(1).max(80), name)
  if (!isUuid(site)) throw notFound()
  return db.transaction(async (t) => {
    await requireAccess(t, c, "manage", site)
    await ownLocation(t, c.orgId, site)
    const [r] = await t.execute<{ id: string }>(
      sql`insert into production_station(org_id,location_id,name,created_by) values(${c.orgId},${site},${label},${c.user.id}) on conflict do nothing returning id`,
    )
    if (!r) throw conflict("This location already has a station with that name.")
    await log(
      t,
      c,
      "production.station_added",
      "Added station " + label,
      "production_station",
      r.id,
    )
    return r.id
  })
}
export async function publishRoute(
  c: Actor,
  bom: string,
  site: string,
  stations: string[],
  version: number,
) {
  if (
    !isUuid(bom) ||
    !isUuid(site) ||
    !Array.isArray(stations) ||
    !stations.length ||
    !stations.every(isUuid) ||
    !Number.isSafeInteger(version)
  )
    throw conflict("Choose a station for every operation.")
  return db.transaction(async (t) => {
    await requireAccess(t, c, "manage", site)
    await ownLocation(t, c.orgId, site)
    const ids = sql`array[${sql.join(
      stations.map((id) => sql`${id}::uuid`),
      sql`,`,
    )}]`
    const [r] = await t.execute<{
      id: string
    }>(sql`insert into production_route(org_id,bom_id,location_id,version,stations,created_by)
 select ${c.orgId},${bom},${site},${version + 1},${ids},${c.user.id}
 where (select count(*) from bom_operation where org_id=${c.orgId} and bom_id=${bom})=${stations.length}
 and (select count(*) from production_station where location_id=${site} and org_id=${c.orgId} and id=any(${ids}))=${new Set(stations).size}
 and (select coalesce(max(version),0) from production_route where org_id=${c.orgId} and bom_id=${bom} and location_id=${site})=${version}
 on conflict do nothing returning id`)
    if (!r) throw conflict("Check the recipe version and stations at this location, then refresh.")
    await log(
      t,
      c,
      "production.route_published",
      "Published route v" + (version + 1),
      "production_route",
      r.id,
    )
    return r.id
  })
}

type Plan = {
  standard: string | null
  equipment: boolean
  materials: boolean
  cards: boolean
  review: boolean
  version: number
  revision: number
  routeVersion: number | null
  ready: number
  canClose: boolean
  status: string | null
  note: string | null
  approved: boolean
  steps: string[]
}
export async function orderPlan(c: Actor, id: string, t: Db = db) {
  const [p] =
    await t.execute<Plan>(sql`select p.cards,p.review,p.materials,p.standard,p.equipment,p.version,w.draft_revision revision,r.version "routeVersion",
 coalesce((select done from production_card where work_order_id=w.id order by step desc limit 1)-w.produced_milli-w.held_milli-w.scrap_milli,0)::float8 ready,
 not exists(select from production_card card left join production_time timer on timer.card_id=card.id and timer.stopped is null
 where card.work_order_id=w.id and (card.done<>w.produced_milli+w.held_milli+w.scrap_milli or timer.id is not null)) "canClose",a.status,d.note,release_reviewed(w) approved,
 array(select o.name||' · '||s.name from (select name,row_number() over(order by position,id) n from bom_operation where bom_id=w.bom_id) o join production_station s on s.id=r.stations[o.n] order by o.n) steps
 from work_order w join production_policy p on p.org_id=w.org_id and p.version=w.policy_version
 left join production_route r on r.id=w.route_id
 left join lateral(select id,status from approval_request where org_id=w.org_id and doc_type='production_release' and doc_id=w.id and category=w.draft_revision::text order by created_at desc limit 1) a on true
 left join approval_decision d on d.request_id=a.id
 where w.id=${id} and w.org_id=${c.orgId} and production_can(w.org_id,${c.user.id},'read',w.location_id)`)
  return p ?? null
}
async function draft(t: Tx, c: Actor, id: string, revision: number) {
  if (!isUuid(id)) throw notFound()
  const [w] = await t.execute<{
    location_id: string
    number: string
    currency: string
    qty: number
    name: string
  }>(
    sql`select w.location_id,w.number,w.currency,w.quantity_milli::float8 qty,p.name from work_order w join product p on p.id=w.product_id where w.id=${id} and w.org_id=${c.orgId} and w.status='draft' and w.draft_revision=${revision} for update of w`,
  )
  if (!w) throw changed()
  await requireAccess(t, c, "write", w.location_id)
  return w
}
export async function refreshRoute(c: Actor, id: string, revision: number) {
  await db.transaction(async (t) => {
    await draft(t, c, id, revision)
    const plan = await orderPlan(c, id, t)
    if (!plan?.cards) throw changed()
    const [r] = await t.execute(
      sql`update work_order set route_id=null,draft_revision=draft_revision+1 where id=${id} and org_id=${c.orgId} returning route_id`,
    )
    if (!r?.route_id) throw conflict("Publish a route for this recipe and location first.")
    if ((await orderPlan(c, id, t))?.routeVersion === plan.routeVersion)
      throw conflict("Already using the latest route.")
    await log(t, c, "work_order.replanned", "Applied latest route", "work_order", id)
  })
}
export async function requestRelease(c: Actor, id: string, revision: number) {
  return db.transaction(async (t) => {
    const w = await draft(t, c, id, revision)
    const p = await orderPlan(c, id, t)
    if (!p?.review || p.approved || p.status === "pending") throw changed()
    if (p.cards && !p.routeVersion) throw conflict("Apply a route before review.")
    if (
      !(
        await t.execute(
          sql`select id from production_reviewers(${c.orgId},${id},${c.user.id}) limit 1`,
        )
      ).length
    )
      throw conflict(
        "Add a different reviewer with Production read and release review rights at this location.",
      )
    const [req] = await t
      .insert(approvalRequest)
      .values({
        orgId: c.orgId,
        docType: "production_release",
        docId: id,
        category: String(revision),
        title: `Release ${w.number} · ${formatStockQuantity(w.qty)} × ${w.name}`.slice(0, 200),
        link: "/production/work-orders/" + id,
        amountCents: 0,
        currency: w.currency,
        requesterId: c.user.id,
        steps: [{ approverType: "role", approverRole: "assigned", approverUserId: null }],
      })
      .returning({ id: approvalRequest.id })
    if (!req) throw changed()
    await emit(t, {
      orgId: c.orgId,
      type: "approval.requested",
      payload: { requestId: req.id, docType: "production_release", docId: id },
      ref: { type: "approval_request", id: req.id },
      actorId: c.user.id,
    })
    return req.id
  })
}

export async function checkManaged(
  t: Tx,
  c: Actor,
  w: WorkOrder,
  action: "edit" | "release" | "close" | "report" | "issue",
  quantity = 0,
) {
  if (!w.policyVersion) return
  await requireAccess(
    t,
    c,
    action === "report" || action === "issue" ? "complete" : "write",
    w.locationId,
  )
  if (action === "edit") return
  const p = await orderPlan(c, w.id, t)
  if (!p) throw notFound()
  if (action === "release") {
    if (p.cards && !p.routeVersion) throw conflict("Apply a route before release.")
    if (p.review && !p.approved) throw conflict("An independent release review is required.")
  }
  if (
    (action === "release" || action === "report" || action === "issue") &&
    !(await getFeatures(c.orgId, t)).modules.inventory
  )
    throw conflict("Enable Inventory before releasing or posting managed work.")
  if (!p.cards || w.status === "draft" || action === "issue") return
  const rows = await t.execute<{ done: number; running: boolean }>(
    sql`select done::float8 done,exists(select from production_time where card_id=c.id and stopped is null) running from production_card c where work_order_id=${w.id} order by step`,
  )
  const total = w.producedMilli + w.heldMilli + w.scrapMilli + quantity
  if ((rows.at(-1)?.done ?? 0) < total)
    throw conflict("Report only units handed off by the last job card.")
  if (action === "close" && rows.some((r) => r.running || r.done !== total))
    throw conflict("Pause active timers and reconcile all job card quantities first.")
}

export type ShopCard = {
  id: string
  revision: number
  step: number
  operation: string
  station: string
  site: string
  orderId: string
  number: string
  product: string
  unit: string
  assignee: string | null
  operator: string | null
  equipment: boolean
  machine: string | null
  slotStart: string | null
  slotEnd: string | null
  slotLive: boolean
  started: string | null
  seconds: number
  done: number
  available: number
  target: number
  dispatch: boolean
  mine: boolean
  people: { id: string; name: string }[]
}
export async function jobCards(c: Actor, orderId?: string) {
  await requireAccess(db, c, "read")
  const rows =
    await db.execute<ShopCard>(sql`select c.id,c.revision,c.step,c.operation,s.name station,l.name site,w.id "orderId",w.number,p.name product,p.unit,c.assignee,u.name operator,
 coalesce(policy.equipment,false) equipment,slot.name machine,slot.starts::text "slotStart",slot.ends::text "slotEnd",
 coalesce(slot.starts<=now() and slot.ends>now() and not exists(select from production_time where card_id=c.id and stopped is null and started<slot.starts) and not exists(select from production_service sv where sv.machine_id=slot.machine_id and cleared is null and starts<=now()),false) "slotLive",
 timer.started::text started,coalesce(timer.seconds,0)::float8 seconds,c.done::float8 done,
 (coalesce(prev.done,w.quantity_milli+w.scrap_milli)-c.done)::float8 available,(w.quantity_milli+w.scrap_milli)::float8 target,
 rights.dispatch,rights.mine,case when rights.dispatch then (select jsonb_agg(jsonb_build_object('id',m.user_id,'name',person.name) order by person.name)
 from member m join "user" person on person.id=m.user_id where m.organization_id=c.org_id and production_can(c.org_id,m.user_id,'work',c.location_id)) else '[]'::jsonb end people
 from production_card c join work_order w on w.id=c.work_order_id join product p on p.id=w.product_id
 join location l on l.id=c.location_id join production_station s on s.id=c.station_id
 left join production_policy policy on policy.org_id=w.org_id and policy.version=w.policy_version
 left join lateral(select m.name,s.machine_id,s.starts,s.ends from production_slot s join production_machine m on m.id=s.machine_id
 where s.card_id=c.id and s.released is null and s.ends>now() order by s.starts limit 1) slot on true
 left join "user" u on u.id=c.assignee left join production_card prev on prev.work_order_id=w.id and prev.step=c.step-1
 cross join lateral(select production_can(c.org_id,${c.user.id},'dispatch',c.location_id) dispatch,
 coalesce(c.assignee=${c.user.id},false) and production_can(c.org_id,${c.user.id},'work',c.location_id) mine) rights
 left join lateral(select max(started) filter(where stopped is null) started,sum(extract(epoch from coalesce(stopped,least(now(),(
 select ends from production_slot b where b.card_id=c.id and b.released is null and b.starts<=pt.started and b.ends>pt.started
 )))-started)) seconds from production_time pt where pt.card_id=c.id) timer on true
 where c.org_id=${c.orgId} and (rights.dispatch or rights.mine)
 and ${orderId ? sql`w.id=${orderId}` : sql`w.status in ('released','in_progress')`}
 order by w.due_on nulls last,w.number,c.step`)
  return rows.map((r) => ({ ...r, people: r.people ?? [] }))
}
export type CardCommand =
  | { action: "assign"; userId: string }
  | { action: "start" | "pause" | "recover" }
  | { action: "report"; quantity: string }
export async function changeCard(c: Actor, id: string, revision: number, input: CardCommand) {
  if (
    !isUuid(id) ||
    !Number.isSafeInteger(revision) ||
    !["assign", "start", "pause", "report", "recover"].includes(input?.action)
  )
    throw changed()
  await db.transaction(async (t) => {
    await t.execute(sql`select pg_advisory_xact_lock(hashtextextended(${c.orgId},51))`)
    const [w] = await t.execute<{ id: string; location_id: string }>(
      sql`select w.id,w.location_id from work_order w join production_card c on c.work_order_id=w.id where c.id=${id} and c.org_id=${c.orgId} and w.status in ('released','in_progress') for update of w`,
    )
    if (!w) throw notFound()
    await requireAccess(
      t,
      c,
      input.action === "assign" || input.action === "recover" ? "dispatch" : "work",
      w.location_id,
    )
    const [card] = await t.execute<{
      assignee: string | null
      running: boolean
      available: number
      finished: boolean
    }>(sql`select c.assignee,exists(select from production_time where card_id=c.id and stopped is null) running,
 (coalesce(prev.done,w.quantity_milli+w.scrap_milli)-c.done)::float8 available,c.done>=w.quantity_milli+w.scrap_milli finished
 from production_card c join work_order w on w.id=c.work_order_id left join production_card prev on prev.work_order_id=w.id and prev.step=c.step-1
 where c.id=${id} and c.revision=${revision}`)
    if (!card || card.finished) throw changed()
    let amount = 0
    if (input.action === "assign") {
      if (card.running) throw conflict("Pause this timer before changing operators.")
      if (
        !isUuid(input.userId) ||
        !(
          await t.execute(
            sql`select 1 where production_can(${c.orgId},${input.userId},'work',${w.location_id})`,
          )
        ).length
      )
        throw conflict("Choose an eligible operator at this location.")
    } else if (input.action === "recover") {
      const [operator] = await t.execute(
        sql`select production_can(${c.orgId},${card.assignee},'work',${w.location_id}) eligible`,
      )
      if (!card.running || operator?.eligible)
        throw conflict("Only a timer whose operator has lost access can be recovered.")
    } else {
      if (card.assignee !== c.user.id)
        throw new ProductionError("Only the assigned operator can do that.", 403)
      if (input.action === "start" || input.action === "report") {
        const [blocked] =
          await t.execute(sql`select 1 from work_order w join production_policy p on w.org_id=p.org_id and w.policy_version=p.version
        where w.id=${w.id} and p.equipment and not exists(
        select from production_slot s where s.card_id=${id} and s.released is null and s.starts<=clock_timestamp() and s.ends>clock_timestamp()
        and not exists(select from production_service where machine_id=s.machine_id and cleared is null and starts<=clock_timestamp())
        and not exists(select from production_time where card_id=s.card_id and stopped is null and started<s.starts))`)
        if (blocked)
          throw conflict(
            "Work needs a current machine booking. Pause any expired timer and check the schedule.",
          )
      }
      if (input.action === "start") {
        if (card.running || card.available <= 0)
          throw conflict("Wait for a handoff or refresh this card.")
        await t.execute(
          sql`select id from member where organization_id=${c.orgId} and user_id=${c.user.id} for update`,
        )
        if (
          (
            await t.execute(
              sql`select 1 from production_time where org_id=${c.orgId} and operator_id=${c.user.id} and stopped is null`,
            )
          ).length
        )
          throw conflict("Pause your other timer first.")
      } else if (!card.running) throw conflict("Start the timer first.")
      if (input.action === "report") {
        amount = parseStockQuantity(String(input.quantity)) ?? 0
        if (!amount || amount > card.available)
          throw conflict(
            "Enter a positive quantity up to " + formatStockQuantity(card.available) + ".",
          )
      }
    }
    await t.execute(
      sql`select set_config('coredesk.actor',${c.user.id},true),set_config('coredesk.card_action',${input.action},true)`,
    )
    await t.execute(
      sql`update production_card set revision=revision+1,done=done+${amount},assignee=${input.action === "assign" ? input.userId : card.assignee} where id=${id} and org_id=${c.orgId}`,
    )
    await log(
      t,
      c,
      "production_card." + input.action,
      "Job card: " + input.action,
      "work_order",
      w.id,
      {
        cardId: id,
        revision,
        amount,
        operator: input.action === "assign" ? input.userId : card.assignee,
      },
    )
  })
}

export async function shopAccess(c: Actor) {
  const [row] = await db.execute<{
    cards: boolean
    review: boolean
    equipment: boolean
    materials: boolean
    visible: boolean
    quality: boolean
    showEquipment: boolean
    showQuality: boolean
    showMaterials: boolean
  }>(sql`
 select coalesce(p.equipment,false) equipment,
 (coalesce(p.equipment,false) or exists(select from work_order w join production_policy pinned on pinned.org_id=w.org_id and pinned.version=w.policy_version
 where w.org_id=${c.orgId} and pinned.equipment and w.status in ('draft','released','in_progress') and production_can(w.org_id,${c.user.id},'read',w.location_id))
 or exists(select from production_service sv join production_machine m on m.id=sv.machine_id where sv.org_id=${c.orgId} and sv.cleared is null and production_can(m.org_id,${c.user.id},'read',m.location_id)))
 and (production_can(${c.orgId},${c.user.id},'schedule') or production_can(${c.orgId},${c.user.id},'maintain') or production_can(${c.orgId},${c.user.id},'manage'))
 and retail_has(${c.orgId},${c.user.id},'inventory.move',null) "showEquipment",
 p.standard is not null quality,
 (p.standard is not null or exists(select from work_order w join production_policy pinned on pinned.org_id=w.org_id and pinned.version=w.policy_version
 where w.org_id=${c.orgId} and pinned.standard is not null and w.status in ('draft','released','in_progress')
 and production_can(w.org_id,${c.user.id},'read',w.location_id))) and retail_has(${c.orgId},${c.user.id},'inventory.move',null) "showQuality",
 coalesce(p.materials,false) materials, (coalesce(p.materials,false) or exists(select from work_order w join production_policy pinned on pinned.org_id=w.org_id and pinned.version=w.policy_version where w.org_id=${c.orgId} and pinned.materials and w.status in ('draft','released','in_progress') and retail_has(w.org_id,${c.user.id},'inventory.move',w.location_id))) and retail_has(${c.orgId},${c.user.id},'inventory.move',null) "showMaterials",coalesce(p.cards,false) cards,coalesce(p.review,false) review,
 (production_can(${c.orgId},${c.user.id},'dispatch') or production_can(${c.orgId},${c.user.id},'work'))
 and retail_has(${c.orgId},${c.user.id},'inventory.move',null)
 and (coalesce(p.cards,false) or exists(select from production_card c join work_order w on w.id=c.work_order_id
 where c.org_id=${c.orgId} and w.status in ('released','in_progress') and retail_has(c.org_id,${c.user.id},'inventory.move',c.location_id))) visible
 from (values(1)) seed(n) left join lateral(select cards,review,materials,standard,equipment from production_policy where org_id=${c.orgId} order by version desc limit 1) p on true`)
  return row
}
