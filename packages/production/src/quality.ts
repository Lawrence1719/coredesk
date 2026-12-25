import "server-only"
import { mulDivRound, parseStockQuantity } from "@templates/core"
import { db } from "@templates/db"
import { auditLog, qualityEvent } from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { lockStockProducts, receiveMany, syncReorderTasks } from "@templates/inventory"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import {
  conflict,
  isUuid,
  notFound,
  type ProductionContext,
  ProductionError,
  parse,
} from "./shared"

const command = z.strictObject({
  sourceId: z.uuid(),
  revision: z.int().nonnegative(),
  key: z.uuid(),
  quantity: z.string(),
  action: z.enum(["pass", "rework", "reject", "repair", "dispose", "receive"]),
  note: z.string().trim().max(500),
  minutes: z.int().min(0).max(100000),
})
export type QualityCommand = z.infer<typeof command>
export type QualityRow = {
  id: string
  kind: "hold" | QualityCommand["action"]
  quantityMilli: number
  costCents: number
  available: number
  balanceCents: number
  revision: number
  note: string | null
  minutes: number
  createdAt: string
  completionId: string
  orderId: string
  number: string
  currency: string
  name: string
  unit: string
  site: string
  standard: string
  independent: boolean
  actor: string
  sourceId: string | null
}

// The queue lists residual quantities, not the original batch totals.
// A single order's history includes settled splits and stays readable after closure.
export async function qualityRegister(ctx: ProductionContext, id?: string) {
  if (id !== undefined && !isUuid(id)) throw notFound()
  if (!(await getFeatures(ctx.orgId)).modules.production) throw notFound()
  return Array.from(
    await db.execute<QualityRow>(sql`select b.id,b.kind,b.quantity_milli::float8 "quantityMilli",
 b.cost_cents::float8 "costCents",b.available::float8 available,b.balance_cents::float8 "balanceCents",
 b.next_revision revision,b.note,b.minutes,b.created_at::text "createdAt",b.completion_id "completionId",
 b.source_id "sourceId",coalesce(u.name,'Former user') actor,w.id "orderId",w.number,w.currency,p.name,p.unit,l.name site,policy.standard,
 (b.actor_id<>${ctx.user.id} and c.completed_by is distinct from ${ctx.user.id}) independent
 from quality_balance b join work_order_completion c on c.id=b.completion_id
 join work_order w on w.id=c.work_order_id join production_policy policy on policy.org_id=w.org_id and policy.version=w.policy_version
 join location l on l.id=w.location_id join product p on p.id=w.product_id left join "user" u on u.id=b.actor_id
 where w.org_id=${ctx.orgId} and production_can(w.org_id,${ctx.user.id},'read',w.location_id)
 and ${id ? sql`w.id=${id}` : sql`w.status in ('released','in_progress') and b.available>0 and b.kind not in ('dispose','receive')`}
 order by b.created_at,b.id`),
  )
}

export async function recordQuality(ctx: ProductionContext, input: QualityCommand) {
  const v = parse(command, input)
  const qty = parseStockQuantity(v.quantity)
  if (!qty || qty < 0) throw conflict("Enter a positive quantity.")
  if (!v.note && v.action !== "receive") throw conflict("Record the findings or reason.")
  if (v.action !== "repair" && v.minutes) throw conflict("Only repairs can add labor.")
  const ability =
    v.action === "repair"
      ? "work"
      : v.action === "dispose" || v.action === "receive"
        ? v.action
        : "inspect"
  const { orgId, user } = ctx
  const touched = await db.transaction(async (tx) => {
    // Lock before reading the balance so a concurrent split cannot spend the same units.
    const [w] = await tx.execute<{
      id: string
      number: string
      currency: string
      location_id: string
      product_id: string
      status: string
    }>(sql`
 select w.id,w.number,w.currency,w.location_id,w.product_id,w.status from work_order w
 join work_order_completion c on c.work_order_id=w.id join production_quality_event e on e.completion_id=c.id
 where e.id=${v.sourceId} and w.org_id=${orgId} for update of w`)
    if (!w) throw notFound()
    const f = await getFeatures(orgId, tx)
    const [access] = await tx.execute(
      sql`select production_can(${orgId},${user.id},${ability},${w.location_id}) ok`,
    )
    if (!access?.ok || !f.modules.production || !f.modules.inventory)
      throw new ProductionError("Check your production and stock access at this location.", 403)
    const [dup] = await tx
      .select()
      .from(qualityEvent)
      .where(and(eq(qualityEvent.orgId, orgId), eq(qualityEvent.commandKey, v.key)))
    if (dup) {
      if (
        dup.actorId !== user.id ||
        dup.sourceId !== v.sourceId ||
        dup.kind !== v.action ||
        dup.quantityMilli !== qty ||
        dup.revision !== v.revision ||
        dup.minutes !== v.minutes ||
        dup.note !== v.note
      )
        throw conflict("That submission was used for a different decision.")
      return
    }
    const [b] = await tx.execute<{
      kind: string
      completion_id: string
      available: number
      balance: number
      revision: number
      independent: boolean
      staffed: boolean
    }>(sql`
 select b.kind,b.completion_id,b.available::float8 available,b.balance_cents::float8 balance,b.next_revision revision,
 (b.actor_id<>${user.id} and c.completed_by is distinct from ${user.id}) independent,
 quality_staffed(${orgId},${w.location_id},c.completed_by,${user.id}) staffed
 from quality_balance b join work_order_completion c on c.id=b.completion_id where b.id=${v.sourceId}`)
    if (
      !b ||
      !["released", "in_progress"].includes(w.status) ||
      v.revision !== b.revision ||
      qty > b.available
    )
      throw conflict(
        "The available quantity changed. Refresh the queue and check the remaining units.",
      )
    if (
      ability === "inspect"
        ? !["hold", "repair"].includes(b.kind)
        : b.kind !== ({ work: "rework", dispose: "reject", receive: "pass" } as const)[ability]
    )
      throw conflict("That action isn't available for these units.")
    if ((ability === "inspect" && !b.independent) || (ability === "work" && !b.staffed))
      throw conflict("An independent inspector other than the reporter and repairer is required.")
    let movementId: string | undefined
    if (v.action === "receive") {
      const [product] = await lockStockProducts(tx, orgId, [w.product_id])
      if (!product || product.currency !== w.currency || product.status !== "active")
        throw conflict("Check the finished product’s status and currency.")
      const unitCostCents = mulDivRound(mulDivRound(b.balance, qty, b.available), 1000, qty)
      const [move] = await receiveMany(
        ctx,
        {
          locationId: w.location_id,
          items: [
            { productId: w.product_id, quantityMilli: qty, unitCostCents, currency: w.currency },
          ],
          reference: w.number,
          note: "Quality receipt " + v.key,
          updateCost: f.production.updateProductCost,
        },
        tx,
      )
      if (!move) throw conflict("The receipt could not be posted.")
      movementId = move.id
      await emit(tx, {
        orgId,
        type: "work_order.completed",
        payload: {
          workOrderId: w.id,
          productId: w.product_id,
          producedMilli: qty,
          unitCostCents,
          finished: false,
        },
        ref: { type: "work_order", id: w.id },
        actorId: user.id,
      })
    }
    const [event] = await tx
      .insert(qualityEvent)
      .values({
        orgId,
        completionId: b.completion_id,
        sourceId: v.sourceId,
        kind: v.action,
        quantityMilli: qty,
        actorId: user.id,
        commandKey: v.key,
        note: v.note,
        minutes: v.minutes,
        revision: v.revision,
        movementId,
      })
      .returning()
    await tx.insert(auditLog).values({
      orgId,
      actorId: user.id,
      actorName: user.name,
      actorEmail: user.email,
      action: "production_quality." + v.action,
      summary: w.number + " · Quality: " + v.action,
      targetType: "work_order",
      targetId: w.id,
      metadata: {
        eventId: event?.id,
        completionId: b.completion_id,
        quantityMilli: qty,
        movementId,
      },
    })
    return movementId ? w.product_id : undefined
  })
  if (touched) await syncReorderTasks(ctx, [touched])
}
