import "server-only"
import { randomUUID } from "node:crypto"
import { db } from "@templates/db"
import { auditLog } from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import { sql } from "drizzle-orm"
import { z } from "zod"
import {
  type ProductionContext as Actor,
  conflict,
  type Db,
  notFound,
  ProductionError,
  parse,
} from "./shared"
import { shopAccess } from "./shop-floor"

const interval = z.object({ start: z.iso.datetime(), end: z.iso.datetime() })
const machine = z.uuid(),
  reason = z.string().trim().min(1).max(500)
const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("machine"),
    station: z.uuid(),
    name: z.string().trim().min(1).max(100),
    setup: z.int().min(0).max(1440),
  }),
  interval.extend({ action: z.literal("shift"), machine }),
  interval.extend({ action: z.literal("service"), machine, reason }),
  z.object({ action: z.literal("breakdown"), machine, reason, key: z.uuid() }),
  z.object({ action: z.literal("clear"), ticket: z.uuid(), reason }),
  z.object({
    action: z.literal("book"),
    cardId: z.uuid(),
    machine,
    slots: z.array(interval).min(1),
  }),
  z.object({ action: z.literal("release"), booking: z.uuid(), reason }),
])
export type EquipmentCommand = z.infer<typeof command>
type Machine = {
  businessRef: string | null
  id: string
  stationId: string
  name: string
  station: string
  site: string
  setup: number
}
type Window = { machineId: string; start: number; end: number }
type Ticket = {
  id: string
  machineId: string
  start: number
  end: number | null
  reason: string
  resolution: string | null
  cleared: number | null
}
type Slot = Window & { booking: string; cardId: string }
type Card = {
  id: string
  orderId: string
  number: string
  product: string
  operation: string
  stationId: string
  step: number
  run: number
  dueOn: string | null
  interrupted: boolean
  running: boolean
}
const iso = (ms: number) => new Date(ms).toISOString()
const span = (s: Window) => ({ start: iso(s.start), end: iso(s.end) })

// Reserve setup only once. Work may cross breaks, never machines.
function propose(card: Card, earliest: number, machines: Machine[], free: Window[]) {
  let best: null | {
    cardId: string
    machine: string
    slots: ReturnType<typeof span>[]
    minutes: number
    late: boolean
  } = null
  let finish = Infinity
  for (const m of machines) {
    if (m.stationId !== card.stationId) continue
    const minutes = card.run + m.setup
    let remaining = minutes * 60000
    const slots = []
    for (const gap of free) {
      if (gap.machineId !== m.id || gap.end <= earliest) continue
      const start = Math.max(earliest, gap.start),
        end = Math.min(gap.end, start + remaining)
      slots.push(span({ machineId: m.id, start, end }))
      remaining -= end - start
      if (remaining === 0) {
        if (end < finish) {
          best = {
            cardId: card.id,
            machine: m.id,
            minutes,
            slots,
            late: !!card.dueOn && iso(end).slice(0, 10) > card.dueOn,
          }
          finish = end
        }
        break
      }
    }
  }
  return best
}

function capacity(shifts: Window[], slots: Slot[], tickets: Ticket[], now: number) {
  const blocked: Window[] = [...slots]
  for (const t of tickets) {
    if (t.cleared !== null) continue
    blocked.push({ ...t, end: t.end === null || t.end <= now ? Infinity : t.end })
  }
  blocked.sort((a, b) => a.start - b.start)
  const free: Window[] = []
  for (const shift of shifts) {
    let start = Math.max(shift.start, Math.floor(now / 60000) * 60000)
    for (const b of blocked) {
      if (b.machineId !== shift.machineId || b.end <= start || b.start >= shift.end) continue
      if (b.start > start) free.push({ ...shift, start, end: b.start })
      start = Math.max(start, b.end)
    }
    if (start < shift.end) free.push({ ...shift, start })
  }
  return free
}
const denied = () => new ProductionError("You cannot manage equipment at this location.", 403)
async function readBoard(c: Actor, t: Db) {
  const stations = await t.execute<{
    id: string
    site: string
    name: string
  }>(sql`select s.id,l.name site,s.name from production_station s join location l on l.id=s.location_id
 where s.org_id=${c.orgId} and production_can(s.org_id,${c.user.id},'read',s.location_id) order by l.name,s.name`)
  const visible = sql`m.org_id=${c.orgId} and production_can(m.org_id,${c.user.id},'read',m.location_id)`
  const machines =
    await t.execute<Machine>(sql`select m.id,m.business_ref "businessRef",m.station_id "stationId",m.name,m.setup,s.name station,l.name site from production_machine m
 join production_station s on s.id=m.station_id join location l on l.id=m.location_id where ${visible} order by l.name,m.name,m.id`)
  const times = sql`s.machine_id "machineId",(extract(epoch from s.starts)*1000)::float8 "start",(extract(epoch from s.ends)*1000)::float8 "end"`
  const shifts = await t.execute<Window>(
    sql`select ${times} from production_shift s join production_machine m on m.id=s.machine_id where ${visible} and s.ends>now() order by s.starts`,
  )
  const tickets = await t.execute<Ticket>(
    sql`select s.id,${times},s.reason,s.resolution,(extract(epoch from s.cleared)*1000)::float8 cleared from production_service s join production_machine m on m.id=s.machine_id where ${visible} order by s.cleared nulls first,s.starts`,
  )
  const slots = await t.execute<Slot>(
    sql`select ${times},s.booking,s.card_id "cardId" from production_slot s join production_machine m on m.id=s.machine_id where ${visible} and s.released is null order by s.starts`,
  )
  const rows =
    await t.execute<Card>(sql`select c.id,c.operation,c.station_id "stationId",c.step,w.number,w.id "orderId",w.due_on::text "dueOn",p.name product,
 greatest(1,ceil(op.minutes::numeric*(w.quantity_milli+w.scrap_milli-c.done)/b.output_qty_milli))::float8 run,
 exists(select from production_time where card_id=c.id and stopped is null) running,
 coalesce((select service_id is not null from production_slot where card_id=c.id order by created_at desc limit 1),false) interrupted
 from production_card c join work_order w on w.id=c.work_order_id join production_policy policy on policy.org_id=w.org_id and policy.version=w.policy_version
 join product p on p.id=w.product_id join bom b on b.id=w.bom_id
 cross join lateral(select minutes from bom_operation where bom_id=b.id order by position,id offset (c.step-1) limit 1) op
 where c.org_id=${c.orgId} and policy.equipment and w.status in ('released','in_progress') and c.done<w.quantity_milli+w.scrap_milli
 and production_can(c.org_id,${c.user.id},'read',c.location_id) order by w.due_on nulls last,w.number,c.step`)
  const [clock] = await t.execute<{ ms: number }>(
    sql`select (extract(epoch from clock_timestamp())*1000)::float8 ms`,
  )
  if (!clock) throw notFound()
  const now = clock.ms
  const free = capacity(shifts, slots, tickets, now)
  const byCard = new Map<string, Slot[]>()
  for (const s of slots) {
    const list = byCard.get(s.cardId) ?? []
    list.push(s)
    byCard.set(s.cardId, list)
  }
  const steps = new Map(rows.map((r) => [r.orderId + ":" + r.step, r.id]))
  const cards = rows.map((card) => {
    const segments = byCard.get(card.id) ?? [],
      first = segments[0]
    const booking = first
      ? {
          id: first.booking,
          machine: first.machineId,
          slots: segments.map(span),
          expired: (segments.at(-1)?.end ?? 0) <= now,
        }
      : null
    const prev = steps.get(card.orderId + ":" + (card.step - 1))
    const after = prev ? (byCard.get(prev)?.at(-1)?.end ?? 0) : Infinity
    const waiting = after <= now
    const proposal = booking || waiting ? null : propose(card, prev ? after : 0, machines, free)
    return { ...card, booking, proposal, waiting }
  })
  return {
    now,
    machines: [...machines],
    stations: [...stations],
    cards,
    shifts: [...shifts],
    tickets: [...tickets],
    free,
  }
}
async function checkAccess(c: Actor) {
  if (!(await getFeatures(c.orgId)).modules.production || !(await shopAccess(c))?.showEquipment)
    throw denied()
}
export async function equipmentBoard(c: Actor) {
  await checkAccess(c)
  return db.transaction((t) => readBoard(c, t), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  })
}
export async function manageEquipment(c: Actor, input: EquipmentCommand): Promise<string> {
  const v = parse(command, input)
  await checkAccess(c)
  const { orgId, user } = c
  const ability =
    v.action === "machine"
      ? "manage"
      : v.action === "book" || v.action === "release" || v.action === "shift"
        ? "schedule"
        : "maintain"
  try {
    return await db.transaction(async (t) => {
      await t.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${orgId},51)),set_config('coredesk.actor',${user.id},true)`,
      )
      const target =
        v.action === "machine"
          ? sql`select location_id from production_station where id=${v.station} and org_id=${orgId}`
          : v.action === "release"
            ? sql`select m.location_id from production_machine m join production_slot s on s.machine_id=m.id where s.booking=${v.booking} and s.released is null and m.org_id=${orgId}`
            : v.action === "clear"
              ? sql`select m.location_id from production_machine m join production_service s on s.machine_id=m.id where s.id=${v.ticket} and m.org_id=${orgId}`
              : sql`select location_id from production_machine where id=${v.machine} and org_id=${orgId}`
      if (
        !(
          await t.execute(
            sql`select 1 from (${target}) target where production_can(${orgId},${user.id},${ability},target.location_id)`,
          )
        ).length
      )
        throw denied()
      let id: string = randomUUID()
      switch (v.action) {
        case "machine":
          await t.execute(sql`insert into production_machine(id,org_id,location_id,station_id,name,setup,created_by)
 select ${id},org_id,location_id,id,${v.name},${v.setup},${user.id} from production_station where id=${v.station} and org_id=${orgId}`)
          break
        case "shift":
          await t.execute(
            sql`insert into production_shift(id,org_id,machine_id,starts,ends,created_by) values(${id},${orgId},${v.machine},${v.start},${v.end},${user.id})`,
          )
          break
        case "book": {
          // Coordinate with order closure, which also releases any bookings.
          const locked =
            await t.execute(sql`select w.id from work_order w join production_card c on c.work_order_id=w.id
           where c.id=${v.cardId} and w.org_id=${orgId} and production_can(w.org_id,${user.id},'schedule',w.location_id)
           and w.status in ('released','in_progress') for update of w`)
          if (!locked.length) throw notFound()
          const board = await readBoard(c, t)
          const plan = board.cards.find((r) => r.id === v.cardId)?.proposal
          if (
            !plan ||
            plan.machine !== v.machine ||
            JSON.stringify(plan.slots) !== JSON.stringify(v.slots)
          )
            throw conflict("Capacity changed. Refresh and check the new times before booking.")
          for (const s of plan.slots)
            await t.execute(sql`insert into production_slot(org_id,machine_id,card_id,booking,starts,ends,created_by)
 values(${orgId},${v.machine},${v.cardId},${id},${s.start},${s.end},${user.id})`)
          break
        }
        case "release":
          id = v.booking
          await t.execute(sql`update production_slot set released=now(),reason=${v.reason} where org_id=${orgId} and released is null and card_id in (
 select c.id from production_slot s join production_card hit on hit.id=s.card_id join production_card c on c.work_order_id=hit.work_order_id and c.step>=hit.step
 where s.org_id=${orgId} and s.booking=${v.booking} and s.released is null)`)
          break
        case "service":
        case "breakdown": {
          const same =
            v.action === "service"
              ? sql`machine_id=${v.machine} and starts=${v.start}`
              : sql`command_key=${v.key}`
          const [prior] = await t.execute<{ id: string; matches: boolean }>(
            sql`select id,created_by=${user.id} and machine_id=${v.machine} and reason=${v.reason} and ends is not distinct from ${v.action === "service" ? v.end : null}::timestamptz matches from production_service where org_id=${orgId} and ${same}`,
          )
          if (prior) {
            if (!prior.matches) throw conflict("A different maintenance ticket already exists.")
            return prior.id
          }
          await t.execute(sql`insert into production_service(id,org_id,machine_id,starts,ends,command_key,reason,created_by)
 values(${id},${orgId},${v.machine},${v.action === "service" ? v.start : sql`clock_timestamp()`},${v.action === "service" ? v.end : null},${v.action === "breakdown" ? v.key : null},${v.reason},${user.id})`)
          break
        }
        case "clear":
          id = v.ticket
          if (
            !(
              await t.execute(
                sql`update production_service set resolution=${v.reason},cleared_by=${user.id},cleared=clock_timestamp() where org_id=${orgId} and id=${id} and cleared is null returning id`,
              )
            ).length
          )
            throw notFound()
          break
      }
      await t.insert(auditLog).values({
        orgId,
        actorId: user.id,
        actorName: user.name,
        actorEmail: user.email,
        action: "production_equipment." + v.action,
        summary: "Production equipment: " + v.action,
        targetType: "production_equipment",
        targetId: id,
        metadata: v,
      })
      return id
    })
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code
    if (code === "23P01" || code === "23505")
      throw conflict("This machine name, shift, booking or service window is already taken.")
    if (code === "23514")
      throw conflict(
        "Check the machine, shift and service times. Pause running work before moving a booking.",
      )
    throw e
  }
}
