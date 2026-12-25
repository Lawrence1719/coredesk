import "server-only"
import { parseStockQuantity } from "@templates/core"
import { db } from "@templates/db"
import { auditLog, materialEvent, type WorkOrder, workOrder } from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import { lockStockProducts, receiveMany, syncReorderTasks } from "@templates/inventory"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { materialTarget } from "./definitions"
import {
  type ProductionContext as Actor,
  conflict,
  type Db,
  isUuid,
  notFound,
  ProductionError,
  parse,
  type Tx,
} from "./shared"

type Lot = { id: string; available: number; cents: number; unitCost: number; createdAt: string }
export type MaterialRow = {
  orderId: string
  number: string
  site: string
  locationId: string
  currency: string
  dueOn: string | null
  materialId: string
  productId: string
  name: string
  unit: string
  revision: number
  requiredMilli: number
  issuedMilli: number
  usedMilli: number
  reservedMilli: number
  freeMilli: number
  returnedMilli: number
  wipMilli: number
  wipCents: number
  lots: Lot[]
}

// The site balance excludes ALL holds; a pick can additionally spend its own order's hold.
export async function materialRegister(ctx: Actor, id?: string, t: Db = db) {
  if (id !== undefined && !isUuid(id)) throw notFound()
  if (!(await getFeatures(ctx.orgId, t)).modules.production) throw notFound()
  const rows = await t.execute<MaterialRow>(sql`
 select w.id "orderId",w.number,l.name site,l.id "locationId",w.currency,w.due_on::text "dueOn",
 m.id "materialId",m.component_id "productId",p.name,p.unit,coalesce(b.revision,0) revision,
 ceil(m.required_milli::numeric*(w.quantity_milli+w.scrap_milli)/w.quantity_milli)::float8 "requiredMilli",
 m.issued_milli::float8 "issuedMilli", coalesce(b.used,0)::float8 "usedMilli",coalesce(b.held,0)::float8 "reservedMilli",
 coalesce(s.quantity_milli-s.reserved_milli,0)::float8 "freeMilli",coalesce(b.returned,0)::float8 "returnedMilli",
 coalesce(b.wip,0)::float8 "wipMilli",coalesce(b.cents,0)::float8 "wipCents",
 coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'available',i.available,'cents',i.cents,'unitCost',i.unit_cost_cents,'createdAt',i.created_at) order by i.created_at,i.id)
 from production_lot_balance i where i.material_id=m.id and i.available>0),'[]'::jsonb) lots
 from work_order w join production_policy policy on policy.org_id=w.org_id and policy.version=w.policy_version and policy.materials
 join work_order_material m on m.work_order_id=w.id join location l on l.id=w.location_id join product p on p.id=m.component_id
 left join stock_level s on s.location_id=l.id and s.product_id=p.id
 left join production_line_balance b on b.material_id=m.id
 where w.org_id=${ctx.orgId} and production_can(w.org_id,${ctx.user.id},'read',w.location_id)
 and ${id ? sql`w.id=${id}` : sql`w.status in ('released','in_progress')`}
 order by w.due_on nulls last,w.number,p.name,m.id`)
  return [...rows]
}
const command = z.strictObject({
  action: z.enum(["reserve", "release", "return"]),
  materialId: z.uuid(),
  issueId: z.uuid().optional(),
  quantity: z.string(),
  key: z.uuid(),
  revision: z.int().nonnegative(),
})
export type MaterialCommand = z.input<typeof command>

export async function moveMaterial(ctx: Actor, id: string, input: MaterialCommand) {
  const v = parse(command, input)
  const qty = parseStockQuantity(v.quantity)
  if (!isUuid(id) || !qty || !!v.issueId !== (v.action === "return"))
    throw conflict("Choose an action and enter a positive quantity.")
  const productId = await db.transaction(async (t) => {
    const [w] = await t
      .select()
      .from(workOrder)
      .where(and(eq(workOrder.id, id), eq(workOrder.orgId, ctx.orgId)))
      .for("update")
    if (!w) throw notFound()
    const ability = v.action === "return" ? "return" : "complete"
    const [rights] = await t.execute(
      sql`select production_can(${ctx.orgId},${ctx.user.id},${ability},${w.locationId}) allowed`,
    )
    const f = await getFeatures(ctx.orgId, t)
    if (!rights?.allowed || !f.modules.production || !f.modules.inventory)
      throw new ProductionError("This material action is not available at this location.", 403)
    const [previous] = await t
      .select()
      .from(materialEvent)
      .where(and(eq(materialEvent.orgId, ctx.orgId), eq(materialEvent.commandKey, v.key)))
    const row = (await materialRegister(ctx, id, t)).find((r) => r.materialId === v.materialId)
    if (!row) throw notFound()
    if (previous) {
      if (
        previous.actorId !== ctx.user.id ||
        previous.kind !== v.action ||
        previous.materialId !== row.materialId ||
        previous.quantityMilli !== qty ||
        previous.issueId !== (v.issueId ?? null)
      )
        throw conflict("This submission already has different details.")
      return
    }
    if (!["released", "in_progress"].includes(w.status) || row.revision !== v.revision)
      throw conflict("Materials changed. Refresh and try again.")
    const [part] = await lockStockProducts(t, ctx.orgId, [row.productId])
    if (!part) throw notFound()
    let movementId: string | undefined
    if (v.action === "return") {
      const lot = row.lots.find((i) => i.id === v.issueId)
      if (!lot || qty > lot.available) throw conflict("Return only unused units from this issue.")
      if (part.currency !== w.currency)
        throw conflict("The material currency no longer matches this order.")
      const [movement] = await receiveMany(
        ctx,
        {
          locationId: w.locationId,
          reference: w.number,
          note: "Unused material returned",
          updateCost: false,
          items: [
            {
              productId: part.id,
              quantityMilli: qty,
              unitCostCents: lot.unitCost,
              currency: w.currency,
            },
          ],
        },
        t,
      )
      if (!movement) throw notFound()
      movementId = movement.id
    } else if (v.action === "reserve") {
      const [balance] = await t.execute(
        sql`select (quantity_milli-reserved_milli)::float8 free from stock_level where product_id=${part.id} and location_id=${w.locationId} for update`,
      )
      if (
        qty > Number(balance?.free ?? 0) ||
        qty > row.requiredMilli - row.issuedMilli - row.reservedMilli
      )
        throw conflict("Reserve only free stock still needed for this order.")
    } else if (qty > row.reservedMilli)
      throw conflict("Release only this order’s reserved quantity.")
    const [entry] = await t
      .insert(materialEvent)
      .values({
        orgId: ctx.orgId,
        materialId: row.materialId,
        actorId: ctx.user.id,
        quantityMilli: qty,
        kind: v.action,
        issueId: v.issueId,
        movementId,
        commandKey: v.key,
      })
      .returning()
    if (!entry) throw notFound()
    if (v.action === "return")
      await t
        .update(workOrder)
        .set({ materialCostCents: w.materialCostCents - entry.costCents })
        .where(eq(workOrder.id, id))
    await t.insert(auditLog).values({
      orgId: ctx.orgId,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      actorEmail: ctx.user.email,
      action: "production_material." + v.action,
      summary: w.number + " · " + v.action + " · " + row.name,
      targetType: "work_order",
      targetId: id,
      metadata: {
        materialId: row.materialId,
        quantityMilli: qty,
        issueId: v.issueId,
        movementId,
        costCents: entry.costCents,
      },
    })
    return movementId ? part.id : undefined
  })
  if (productId) await syncReorderTasks(ctx, [productId])
}

export async function requireSettled(t: Tx, ctx: Actor, w: WorkOrder) {
  if (!w.policyVersion) return
  const lines = await materialRegister(ctx, w.id, t)
  if (lines.some((r) => r.reservedMilli || r.wipMilli))
    throw conflict("Release reservations and return unused materials before closing.")
}

/** Called after Inventory posts the issues, in the same locked order transaction.
 * Use FIFO issue lots and the cumulative recipe target, never the current catalogue cost. */
export async function allocateInputs(t: Tx, ctx: Actor, w: WorkOrder, through: number | null) {
  const rows = await t.execute<{
    id: string
    required: number
    used: number
    issuedCost: number
  }>(sql`
 select m.id,m.required_milli::float8 required,coalesce(b.used,0)::float8 used,m.issued_cost_cents::float8 "issuedCost"
 from work_order_material m left join production_line_balance b on b.material_id=m.id
 where m.work_order_id=${w.id} and m.org_id=${ctx.orgId}`)
  let total = 0
  for (const m of rows) {
    total += m.issuedCost
    if (through === null) continue
    let left = materialTarget(m.required, through, w.quantityMilli) - m.used
    if (!left) continue
    const lots = await t.execute<{ id: string; available: number }>(
      sql`select id,available::float8 available from production_lot_balance where material_id=${m.id} and available>0 order by created_at,id`,
    )
    for (const lot of lots) {
      const quantityMilli = Math.min(lot.available, left)
      await t.insert(materialEvent).values({
        orgId: ctx.orgId,
        materialId: m.id,
        actorId: ctx.user.id,
        kind: "use",
        issueId: lot.id,
        quantityMilli,
      })
      left -= quantityMilli
      if (!left) break
    }
    if (left) throw conflict("Issue the missing material before posting output.")
  }
  const [b] =
    await t.execute(sql`select coalesce(sum(b.cents),0)::float8 cents,coalesce(bool_or(b.wip>0 or b.held>0),false) unsettled
 from work_order_material m join production_line_balance b on b.material_id=m.id where m.work_order_id=${w.id}`)
  return { total, allocated: total - Number(b?.cents), unsettled: !!b?.unsettled }
}
