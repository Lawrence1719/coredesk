import { scopedAccess, siteFilter } from "@templates/db/scope"
import "server-only"

import { audit } from "@templates/audit"
import { mulDivRound } from "@templates/core"
import { db, type TableParams, tableWindow } from "@templates/db"
import {
  auditLog,
  bom,
  bomComponent,
  bomOperation,
  location,
  materialEvent,
  product,
  salesOrder,
  salesOrderLine,
  stockLevel,
  user,
  type WorkOrder,
  workOrder,
  workOrderCompletion,
  workOrderMaterial,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import {
  issueMany,
  lockStockProducts,
  receiveMany,
  sendLowStockAlerts,
  syncReorderTasks,
} from "@templates/inventory"
import { suggestedOrder } from "@templates/inventory/definitions"
import {
  createRequest,
  lockReplenishment,
  submitRequest,
  supplyForProducts,
} from "@templates/purchasing"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import {
  type CompletionInput,
  completionInputSchema,
  componentNeed,
  costOf,
  formatQuantity,
  type IssueInput,
  issueInputSchema,
  labourCost,
  materialTarget,
  OPEN,
  type WorkOrderInput,
  type WorkOrderStatus,
  workOrderInputSchema,
} from "./definitions"
import { allocateInputs, materialRegister, requireSettled } from "./materials"
import { effortFor } from "./performance"
import {
  conflict,
  type Db,
  invalid,
  isUuid,
  nextNumber,
  notFound,
  ownLocation,
  ownProduct,
  type ProductionContext,
  parse,
  type Tx,
} from "./shared"
import { checkManaged, orderPlan } from "./shop-floor"

type Source = "manual" | "low_stock" | "sales_order" | "planning"

/** Makes a draft work order, copying the active recipe's materials and labour in. */
async function insertWorkOrder(
  tx: Tx,
  orgId: string,
  actorId: string | null,
  o: {
    productId: string
    quantityMilli: number
    locationId: string
    dueOn: string | null
    notes: string | null
    source: Source
    salesOrderId?: string | null
    salesOrderLineId?: string | null
  },
) {
  const [b] = await tx
    .select()
    .from(bom)
    .where(and(eq(bom.orgId, orgId), eq(bom.productId, o.productId), eq(bom.active, true)))
  if (!b) throw invalid({ productId: "This product has no recipe yet. Add one first." })
  const [comps, ops, p, f] = await Promise.all([
    tx.select().from(bomComponent).where(eq(bomComponent.bomId, b.id)),
    tx.select().from(bomOperation).where(eq(bomOperation.bomId, b.id)),
    tx.select().from(product).where(eq(product.id, o.productId)),
    getFeatures(orgId, tx),
  ])
  const batchMinutes = ops.reduce((n, x) => n + x.minutes, 0)
  const batchLabour = ops.reduce((n, x) => n + (x.minutes * x.labourRateCents) / 60, 0)
  const [wo] = await tx
    .insert(workOrder)
    .values({
      orgId,
      number: await nextNumber(tx, orgId),
      productId: o.productId,
      bomId: b.id,
      source: o.source,
      salesOrderId: o.salesOrderId ?? null,
      salesOrderLineId: o.salesOrderLineId ?? null,
      locationId: o.locationId,
      quantityMilli: o.quantityMilli,
      dueOn: o.dueOn,
      currency: p[0]?.currency ?? f.business.currency,
      standardMinutes: Math.round((batchMinutes * o.quantityMilli) / b.outputQtyMilli),
      labourRateCents: batchMinutes ? Math.round((batchLabour * 60) / batchMinutes) : 0,
      notes: o.notes,
      createdBy: actorId,
    })
    .returning()
  if (!wo) throw new Error("insert failed")
  await tx.insert(workOrderMaterial).values(
    comps.map((c) => ({
      orgId,
      workOrderId: wo.id,
      componentId: c.componentId,
      requiredMilli: componentNeed(c, b.outputQtyMilli, o.quantityMilli),
    })),
  )
  return wo
}

export async function createWorkOrder(
  ctx: ProductionContext,
  input: WorkOrderInput,
  source: Source = "manual",
) {
  const v = parse(workOrderInputSchema, input)
  return db.transaction(async (tx) => {
    await ownProduct(tx, ctx.orgId, v.productId)
    await ownLocation(tx, ctx.orgId, v.locationId)
    if (!(await scopedAccess(ctx, "inventory.move", v.locationId, tx)).allowed)
      throw conflict("You cannot plan at this location.")
    return insertWorkOrder(tx, ctx.orgId, ctx.user.id, {
      productId: v.productId,
      quantityMilli: v.quantity,
      locationId: v.locationId,
      dueOn: v.dueOn,
      notes: v.notes,
      source,
    })
  })
}

async function lockWo(tx: Tx, orgId: string, id: string) {
  if (!isUuid(id)) throw notFound()
  const [wo] = await tx
    .select()
    .from(workOrder)
    .where(and(eq(workOrder.id, id), eq(workOrder.orgId, orgId)))
    .for("update")
  if (!wo) throw notFound()
  return wo
}

/** Drafts only: change the quantity, place or date (materials are recalculated from the recipe). */
export async function updateWorkOrder(ctx: ProductionContext, id: string, input: WorkOrderInput) {
  const v = parse(workOrderInputSchema, input)
  await db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    await checkManaged(tx, ctx, wo, "edit")
    if (wo.status !== "draft") throw conflict("Only a draft work order can be changed.")
    if (v.productId !== wo.productId)
      throw invalid({ productId: "Make a new work order for another product" })
    await ownLocation(tx, ctx.orgId, v.locationId)
    if (!(await scopedAccess(ctx, "inventory.move", v.locationId, tx)).allowed)
      throw conflict("You cannot plan at this location.")
    const [b] = await tx.select().from(bom).where(eq(bom.id, wo.bomId))
    const comps = b ? await tx.select().from(bomComponent).where(eq(bomComponent.bomId, b.id)) : []
    const ops = b ? await tx.select().from(bomOperation).where(eq(bomOperation.bomId, b.id)) : []
    if (!b) throw notFound()
    const batchMinutes = ops.reduce((n, x) => n + x.minutes, 0)
    await tx
      .update(workOrder)
      .set({
        quantityMilli: v.quantity,
        locationId: v.locationId,
        dueOn: v.dueOn,
        notes: v.notes,
        standardMinutes: Math.round((batchMinutes * v.quantity) / b.outputQtyMilli),
      })
      .where(eq(workOrder.id, id))
    for (const c of comps)
      await tx
        .update(workOrderMaterial)
        .set({ requiredMilli: componentNeed(c, b.outputQtyMilli, v.quantity) })
        .where(
          and(
            eq(workOrderMaterial.workOrderId, id),
            eq(workOrderMaterial.componentId, c.componentId),
          ),
        )
  })
}

/** Ready to make. Optionally asks Purchasing for the materials that are short. */
export async function releaseWorkOrder(ctx: ProductionContext, id: string) {
  return db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    await checkManaged(tx, ctx, wo, "release")
    if (wo.status !== "draft") throw conflict("Only a draft work order can be released.")
    const [row] = await tx
      .update(workOrder)
      .set({ status: "released", releasedAt: new Date() })
      .where(eq(workOrder.id, id))
      .returning()
    await emit(tx, {
      orgId: ctx.orgId,
      type: "work_order.released",
      payload: { workOrderId: id, productId: wo.productId, quantityMilli: wo.quantityMilli },
      ref: { type: "work_order", id },
      actorId: ctx.user.id,
    })
    const f = await getFeatures(ctx.orgId, tx)
    const request =
      f.production.requestShortagesOnRelease && f.modules.purchasing
        ? await requestShortagesIn(tx, ctx, { releasedFor: id })
        : null
    return { workOrder: row ?? wo, requestId: request?.id ?? null }
  })
}

/** Both issue routes share the work-order lock and Inventory's ordered product
 * locks. Read costs only after locking, so concurrent receipts cannot change
 * the price between costing and stock movement. */
async function postMaterials(
  tx: Tx,
  ctx: ProductionContext,
  wo: WorkOrder,
  request:
    | { kind: "issue"; items: ReturnType<typeof issueInputSchema.parse>["items"] }
    | { kind: "output"; throughMilli: number; automatic: boolean },
) {
  if (!(await scopedAccess(ctx, "inventory.move", wo.locationId, tx)).allowed)
    throw conflict("You cannot move stock at this work order’s location.")
  const materials = await tx
    .select()
    .from(workOrderMaterial)
    .where(and(eq(workOrderMaterial.orgId, ctx.orgId), eq(workOrderMaterial.workOrderId, wo.id)))
  const ids = [wo.productId, ...materials.map((m) => m.componentId)]
  const products = await lockStockProducts(tx, ctx.orgId, ids)
  const wrong = products.find((p) => p.currency !== wo.currency)
  if (wrong)
    throw conflict(
      `${wrong.name} uses ${wrong.currency}. The work order currency is ${wo.currency}. Check product prices first.`,
    )
  const byId = new Map(products.map((p) => [p.id, p]))
  const controlled = wo.policyVersion ? await materialRegister(ctx, wo.id, tx) : []
  const controls = new Map(controlled.map((m) => [m.productId, m]))
  const manual = new Map<string, number>()
  if (request.kind === "issue") {
    for (const [i, line] of request.items.entries()) {
      const m = materials.find((m) => m.id === line.materialId)
      if (!m || manual.has(m.id))
        throw invalid({ items: "Choose each work order material only once." })
      if (
        (line.expectedIssuedMilli !== undefined && line.expectedIssuedMilli !== m.issuedMilli) ||
        (line.expectedRevision !== undefined &&
          line.expectedRevision !== controls.get(m.componentId)?.revision)
      )
        throw conflict("Materials have changed. Refresh before issuing more stock.")
      if (line.quantity > 0 && !Number.isSafeInteger(m.issuedMilli + line.quantity))
        throw invalid({ [`items.${i}.quantity`]: "Quantity too large." })
      manual.set(m.id, line.quantity)
    }
  }
  const items: { productId: string; quantityMilli: number }[] = []
  let total = 0
  let allocated = 0
  for (const m of materials) {
    const p = byId.get(m.componentId)!
    const target =
      request.kind === "output"
        ? materialTarget(m.requiredMilli, request.throughMilli, wo.quantityMilli)
        : 0
    const missing = Math.max(0, target - m.issuedMilli)
    if (request.kind === "output" && !request.automatic && missing > 0)
      throw conflict(
        `Issue ${formatQuantity(missing, p.unit)} more of ${p.name} before reporting this output, including scrap.`,
      )
    const take = request.kind === "issue" ? (manual.get(m.id) ?? 0) : missing
    const issued = m.issuedMilli + take
    let cost = m.issuedCostCents
    if (take > 0) {
      const line = controls.get(p.id)
      if (line) {
        const spent = Math.min(take, line.reservedMilli)
        if (spent)
          await tx.insert(materialEvent).values({
            orgId: ctx.orgId,
            actorId: ctx.user.id,
            kind: "release",
            materialId: m.id,
            quantityMilli: spent,
          })
        items.push({ productId: p.id, quantityMilli: take })
        continue
      }
      // Difference of rounded totals avoids losing cents on small split issues.
      cost += costOf(issued, p.costCents) - costOf(m.issuedMilli, p.costCents)
      items.push({ productId: p.id, quantityMilli: take })
      await tx
        .update(workOrderMaterial)
        .set({ issuedMilli: issued, issuedCostCents: cost })
        .where(eq(workOrderMaterial.id, m.id))
    }
    total += cost
    if (issued) allocated += mulDivRound(cost, target, issued)
  }
  if (request.kind === "issue" && !items.length)
    throw invalid({ items: "Enter what you're taking" })
  const { movements, low } = await issueMany(
    ctx,
    { locationId: wo.locationId, items, reason: "used", reference: wo.number },
    tx,
  )
  if (controls.size) {
    for (const movement of movements) {
      if (!movement) throw notFound()
      const line = controls.get(movement.productId)
      if (!line) throw notFound()
      await tx.insert(materialEvent).values({
        orgId: ctx.orgId,
        actorId: ctx.user.id,
        kind: "issue",
        materialId: line.materialId,
        quantityMilli: -movement.quantityMilli,
        movementId: movement.id,
      })
    }
    return {
      ...(await allocateInputs(
        tx,
        ctx,
        wo,
        request.kind === "output" ? request.throughMilli : null,
      )),
      low,
      ids,
    }
  }
  return { total, allocated, low, ids, unsettled: false }
}

export async function issueMaterials(ctx: ProductionContext, id: string, input: IssueInput) {
  const v = parse(issueInputSchema, input)
  const result = await db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    await checkManaged(tx, ctx, wo, "issue")
    if (!["released", "in_progress"].includes(wo.status))
      throw conflict("Release the work order first.")
    if ((await getFeatures(ctx.orgId, tx)).production.consumption !== "manual")
      throw conflict("Automatic consumption is on. Report output instead of issuing materials.")
    const result = await postMaterials(tx, ctx, wo, { kind: "issue", items: v.items })
    await tx
      .update(workOrder)
      .set({
        status: "in_progress",
        startedAt: wo.startedAt ?? new Date(),
        materialCostCents: result.total,
      })
      .where(eq(workOrder.id, id))
    return result
  })
  await sendLowStockAlerts(ctx, result.low)
  await syncReorderTasks(ctx, result.ids)
}

/**
 * Reports output (and scrap). With backflush, the materials for it are used
 * from stock now; otherwise materials must have been issued. The good units
 * go into stock directly or after a separate quality receipt, at cost: materials, plus labour and overhead by
 * the business's costing level. All in one transaction, under a row lock.
 */
export async function completeWorkOrder(
  ctx: ProductionContext,
  id: string,
  input: CompletionInput,
) {
  const v = parse(completionInputSchema, input)
  if (v.quantity + v.scrap <= 0) throw invalid({ quantity: "Enter what was made" })
  let low: Awaited<ReturnType<typeof issueMany>>["low"] = []
  let touched: string[] = []
  const result = await db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    const quality = !!(wo.policyVersion && (await orderPlan(ctx, id, tx))?.standard)
    if (v.idempotencyKey) {
      const [dup] = await tx
        .select()
        .from(workOrderCompletion)
        .where(
          and(
            eq(workOrderCompletion.orgId, ctx.orgId),
            eq(workOrderCompletion.idempotencyKey, v.idempotencyKey),
          ),
        )
      if (dup) {
        if (wo.policyVersion) {
          const [rights] = await tx.execute(
            sql`select production_can(${ctx.orgId},${ctx.user.id},'complete',${wo.locationId}) allowed`,
          )
          const { modules } = await getFeatures(ctx.orgId, tx)
          if (!rights?.allowed || !modules.production || !modules.inventory) throw notFound()
        }
        if (
          dup.workOrderId !== id ||
          (wo.policyVersion && dup.completedBy !== ctx.user.id) ||
          dup.quantityMilli !== v.quantity ||
          dup.scrapMilli !== v.scrap ||
          (v.labourMinutes !== null &&
            (dup.effortVersion !== null || dup.labourMinutes !== v.labourMinutes))
        )
          throw conflict(
            "That submission was used for different production output. Refresh to continue.",
          )
        return { completion: dup, workOrder: wo, replay: true as const }
      }
    }
    if (!["released", "in_progress"].includes(wo.status))
      throw conflict(
        wo.status === "draft"
          ? "Release the work order first."
          : `This work order is ${wo.status}.`,
      )
    const f = await getFeatures(ctx.orgId, tx)
    const limit = Math.floor((wo.quantityMilli * (100 + f.production.overProducePercent)) / 100)
    if (quality) {
      if (v.scrap) throw conflict("Submit all units for inspection. Scrap is recorded at disposal.")
      const [staff] = await tx.execute(
        sql`select quality_staffed(${ctx.orgId},${wo.locationId},${ctx.user.id},null) ok`,
      )
      if (!staff?.ok)
        throw conflict("Assign another inspector with access to this location before reporting.")
    }
    if (wo.producedMilli + wo.heldMilli + v.quantity > limit)
      throw invalid({
        quantity: `At most ${formatQuantity(Math.max(0, limit - wo.producedMilli - wo.heldMilli))} more can be reported`,
      })
    const share = v.quantity + v.scrap
    const prior = wo.producedMilli + wo.heldMilli + wo.scrapMilli
    await checkManaged(tx, ctx, wo, "report", share)
    const effort = wo.routeId ? await effortFor(tx, ctx, id) : null
    if (effort?.status === "pending")
      throw conflict("Wait for the card time review before reporting output.")
    const approved = effort?.status === "approved" ? effort : null
    if (v.expectedEffort !== undefined && v.expectedEffort !== (approved?.version ?? null))
      throw conflict("The time review changed. Refresh before reporting output.")
    if (approved && (approved.qty !== share || v.labourMinutes !== null))
      throw conflict("Report the exact approved quantity and leave labor minutes blank.")
    const materials = await postMaterials(tx, ctx, wo, {
      kind: "output",
      throughMilli: prior + share,
      automatic: f.production.consumption === "backflush",
    })
    low = materials.low
    touched = materials.ids
    const totalMaterial = materials.total
    const finishing =
      !quality && wo.producedMilli + v.quantity >= wo.quantityMilli && !materials.unsettled
    // Manual issues may cover only this report or several future reports.
    // Never charge previously absorbed inputs twice, even after a mode switch.
    const materialShare = Math.max(
      0,
      (finishing ? totalMaterial : materials.allocated) - wo.absorbedMaterialCents,
    )

    // Labour and overhead.
    const minutes =
      approved?.minutes ??
      v.labourMinutes ??
      mulDivRound(wo.standardMinutes, prior + share, wo.quantityMilli) -
        mulDivRound(wo.standardMinutes, prior, wo.quantityMilli)
    const labour =
      f.production.costing === "materials"
        ? 0
        : (approved?.cents ?? labourCost(minutes, wo.labourRateCents))
    const overhead =
      f.production.costing === "full"
        ? Math.round(((materialShare + labour) * f.production.overheadPercent) / 100)
        : 0
    const unitCost =
      v.quantity > 0 ? Math.round(((materialShare + labour + overhead) * 1000) / v.quantity) : 0

    const [completion] = await tx
      .insert(workOrderCompletion)
      .values({
        orgId: ctx.orgId,
        workOrderId: id,
        quantityMilli: v.quantity,
        scrapMilli: v.scrap,
        effortVersion: approved?.version,
        labourMinutes: minutes,
        materialCostCents: materialShare,
        labourCostCents: labour,
        overheadCostCents: overhead,
        unitCostCents: unitCost,
        idempotencyKey: v.idempotencyKey ?? null,
        completedBy: ctx.user.id,
      })
      .returning()
    if (!completion) throw new Error("insert failed")
    if (!quality && v.quantity > 0)
      await receiveMany(
        ctx,
        {
          locationId: wo.locationId,
          items: [
            {
              productId: wo.productId,
              quantityMilli: v.quantity,
              unitCostCents: unitCost,
              currency: wo.currency,
            },
          ],
          reference: wo.number,
          note: "Made",
          updateCost: f.production.updateProductCost,
        },
        tx,
      )
    const [row] = await tx
      .update(workOrder)
      .set({
        status: finishing ? "completed" : "in_progress",
        producedMilli: wo.producedMilli + (quality ? 0 : v.quantity),
        scrapMilli: wo.scrapMilli + v.scrap,
        materialCostCents: totalMaterial,
        absorbedMaterialCents: wo.absorbedMaterialCents + materialShare,
        labourMinutes: wo.labourMinutes + minutes,
        labourCostCents: wo.labourCostCents + labour,
        overheadCostCents: wo.overheadCostCents + overhead,
        startedAt: wo.startedAt ?? new Date(),
        completedAt: finishing ? new Date() : null,
      })
      .where(eq(workOrder.id, id))
      .returning()
    if (quality) {
      await tx.insert(auditLog).values({
        orgId: ctx.orgId,
        actorId: ctx.user.id,
        actorName: ctx.user.name,
        actorEmail: ctx.user.email,
        action: "production_quality.hold",
        targetType: "work_order",
        targetId: id,
        summary: wo.number + " · Reported for inspection",
        metadata: { completionId: completion.id, quantityMilli: v.quantity },
      })
    } else
      await emit(tx, {
        orgId: ctx.orgId,
        type: "work_order.completed",
        payload: {
          workOrderId: id,
          productId: wo.productId,
          producedMilli: v.quantity,
          unitCostCents: unitCost,
          finished: finishing,
        },
        ref: { type: "work_order", id },
        actorId: ctx.user.id,
      })
    return { completion, workOrder: row ?? wo, replay: false as const }
  })
  if (!result.replay) {
    await sendLowStockAlerts(ctx, low)
    await syncReorderTasks(ctx, touched)
  }
  return result
}

/** Finishes early: what was made is all that will be. */
export async function closeWorkOrder(ctx: ProductionContext, id: string, reason?: string) {
  const wo = await db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    await checkManaged(tx, ctx, wo, "close")
    await requireSettled(tx, ctx, wo)
    if (wo.heldMilli) throw conflict("Resolve held output in Quality before closing.")
    const short =
      wo.producedMilli < wo.quantityMilli &&
      wo.policyVersion &&
      (await orderPlan(ctx, id, tx))?.standard
    const shortReason = short && typeof reason === "string" ? reason.trim() : null
    if (short && (!shortReason || shortReason.length > 500))
      throw conflict("Give a reason for closing short (up to 500 characters).")
    if (wo.status !== "in_progress") throw conflict("Only a work order in progress can be closed.")
    await tx
      .update(workOrder)
      .set({ status: "completed", completedAt: new Date(), shortReason })
      .where(eq(workOrder.id, id))
    return wo
  })
  await audit(
    ctx,
    "work_order.closed",
    `Closed ${wo.number}${wo.producedMilli < wo.quantityMilli ? " early" : ""}`,
    {
      target: { type: "work_order", id },
    },
  )
}

/** Cancels a work order nothing has been used or made for. */
export async function cancelWorkOrder(ctx: ProductionContext, id: string, reason: string) {
  const why = reason.trim().slice(0, 500)
  if (!why) throw invalid({ reason: "Say why" })
  const wo = await db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    await checkManaged(tx, ctx, wo, "close")
    await requireSettled(tx, ctx, wo)
    if (!["draft", "released"].includes(wo.status))
      throw conflict("Materials have been used or output reported. Close it instead.")
    await tx
      .update(workOrder)
      .set({ status: "cancelled", cancelReason: why })
      .where(eq(workOrder.id, id))
    return wo
  })
  await audit(ctx, "work_order.cancelled", `Cancelled ${wo.number}: ${why}`, {
    target: { type: "work_order", id },
  })
}

export async function deleteWorkOrder(ctx: ProductionContext, id: string) {
  await db.transaction(async (tx) => {
    const wo = await lockWo(tx, ctx.orgId, id)
    await checkManaged(tx, ctx, wo, "edit")
    if (wo.status !== "draft") throw conflict("Only a draft can be deleted. Cancel it instead.")
    await tx.delete(workOrder).where(eq(workOrder.id, id))
  })
}

// ---------- Reading ----------

export async function listWorkOrders(
  orgId: string,
  opts: {
    user?: { id: string }
    table?: TableParams
    status?: WorkOrderStatus | WorkOrderStatus[]
    productId?: string
    limit?: number
  } = {},
) {
  const pagination = tableWindow(
    opts.table,
    {
      number: workOrder.number,
      product: product.name,
      made: workOrder.producedMilli,
      due: workOrder.dueOn,
      status: workOrder.status,
    },
    [workOrder.number, product.name, location.name, salesOrder.number],
    opts.limit,
  )
  const statuses = opts.status ? (Array.isArray(opts.status) ? opts.status : [opts.status]) : null
  return db
    .select({
      ...pagination.count,
      wo: workOrder,
      productName: product.name,
      unit: product.unit,
      locationName: location.name,
      orderNumber: salesOrder.number,
    })
    .from(workOrder)
    .innerJoin(product, eq(product.id, workOrder.productId))
    .innerJoin(location, eq(location.id, workOrder.locationId))
    .leftJoin(salesOrder, eq(salesOrder.id, workOrder.salesOrderId))
    .where(
      and(
        pagination.search,
        siteFilter({ orgId, user: opts.user }, "inventory.move", workOrder.locationId),
        eq(workOrder.orgId, orgId),
        statuses ? inArray(workOrder.status, statuses) : undefined,
        opts.productId && isUuid(opts.productId)
          ? eq(workOrder.productId, opts.productId)
          : undefined,
      ),
    )
    .orderBy(...pagination.order(desc(workOrder.createdAt), desc(workOrder.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
}

async function onHandAt(t: Db, productIds: string[], locationId?: string) {
  if (!productIds.length) return new Map<string, number>()
  const rows = await t
    .select({
      id: stockLevel.productId,
      q: sql<number>`sum(${stockLevel.quantityMilli})::bigint`.mapWith(Number),
    })
    .from(stockLevel)
    .where(
      and(
        inArray(stockLevel.productId, productIds),
        locationId ? eq(stockLevel.locationId, locationId) : undefined,
      ),
    )
    .groupBy(stockLevel.productId)
  return new Map(rows.map((r) => [r.id, r.q]))
}

export async function getWorkOrder(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({
      wo: workOrder,
      productName: product.name,
      sku: product.sku,
      unit: product.unit,
      locationName: location.name,
      orderNumber: salesOrder.number,
      bomVersion: bom.version,
      bomOutput: bom.outputQtyMilli,
      createdByName: user.name,
    })
    .from(workOrder)
    .innerJoin(product, eq(product.id, workOrder.productId))
    .innerJoin(location, eq(location.id, workOrder.locationId))
    .innerJoin(bom, eq(bom.id, workOrder.bomId))
    .leftJoin(salesOrder, eq(salesOrder.id, workOrder.salesOrderId))
    .leftJoin(user, eq(user.id, workOrder.createdBy))
    .where(and(eq(workOrder.id, id), eq(workOrder.orgId, orgId)))
  if (!row) return null
  const [materials, completions] = await Promise.all([
    db
      .select({
        m: workOrderMaterial,
        name: product.name,
        sku: product.sku,
        unit: product.unit,
        costCents: product.costCents,
      })
      .from(workOrderMaterial)
      .innerJoin(product, eq(product.id, workOrderMaterial.componentId))
      .where(eq(workOrderMaterial.workOrderId, id))
      .orderBy(asc(product.name)),
    db
      .select({ c: workOrderCompletion, byName: user.name })
      .from(workOrderCompletion)
      .leftJoin(user, eq(user.id, workOrderCompletion.completedBy))
      .where(eq(workOrderCompletion.workOrderId, id))
      .orderBy(asc(workOrderCompletion.createdAt)),
  ])
  const here = await onHandAt(
    db,
    materials.map((m) => m.m.componentId),
    row.wo.locationId,
  )
  return {
    ...row.wo,
    productName: row.productName,
    sku: row.sku,
    unit: row.unit,
    locationName: row.locationName,
    orderNumber: row.orderNumber,
    bomVersion: row.bomVersion,
    createdByName: row.createdByName,
    materials: materials.map(({ m, name, sku, unit, costCents }) => ({
      ...m,
      name,
      sku,
      unit,
      costCents,
      onHandMilli: here.get(m.componentId) ?? 0,
      remainingMilli: ["completed", "cancelled"].includes(row.wo.status)
        ? 0
        : remainingMaterial(row.wo, m),
    })),
    completions: completions.map(({ c, byName }) => ({ ...c, byName })),
  }
}

// Scrap uses inputs without reducing the outstanding good units.
function remainingMaterial(wo: WorkOrder, m: typeof workOrderMaterial.$inferSelect) {
  return Math.max(
    0,
    materialTarget(m.requiredMilli, wo.quantityMilli + wo.scrapMilli, wo.quantityMilli) -
      m.issuedMilli,
  )
}

// ---------- Planning ----------

/**
 * What open work orders still need, against what's on hand, on order from
 * suppliers, and being made by other work orders. One row per material;
 * shortage is what's missing after all three.
 */
export async function materialsPlan(
  orgId: string,
  opts: { workOrderIds?: string[]; releasedFor?: string; user?: { id: string } } = {},
  t: Db = db,
) {
  const rows = await t
    .select({ m: workOrderMaterial, wo: workOrder })
    .from(workOrderMaterial)
    .innerJoin(workOrder, eq(workOrder.id, workOrderMaterial.workOrderId))
    .where(
      and(
        eq(workOrder.orgId, orgId),
        siteFilter({ orgId, user: opts.user }, "inventory.move", workOrder.locationId),
        inArray(workOrder.status, opts.releasedFor ? ["released", "in_progress"] : OPEN),
        opts.workOrderIds ? inArray(workOrder.id, opts.workOrderIds.filter(isUuid)) : undefined,
      ),
    )
  // At release, share available stock across committed work, but never buy
  // unrelated components or include demand from as-yet-unreleased drafts.
  const components = opts.releasedFor
    ? new Set(rows.filter(({ wo }) => wo.id === opts.releasedFor).map(({ m }) => m.componentId))
    : null
  const need = new Map<string, { needMilli: number; workOrders: Set<string>; locationId: string }>()
  for (const { m, wo } of rows) {
    if (components && !components.has(m.componentId)) continue
    const remaining = remainingMaterial(wo, m)
    if (!remaining) continue
    const cur = need.get(m.componentId) ?? {
      needMilli: 0,
      workOrders: new Set<string>(),
      locationId: wo.locationId,
    }
    cur.needMilli += remaining
    cur.workOrders.add(wo.number)
    need.set(m.componentId, cur)
  }
  const ids = [...need.keys()]
  if (!ids.length) return []
  const [products, boms] = await Promise.all([
    supplyForProducts(t, orgId, ids),
    t
      .select({ productId: bom.productId })
      .from(bom)
      .where(and(inArray(bom.productId, ids), eq(bom.active, true))),
  ])
  // Made materials already being made count as coming in.
  const making = await t
    .select({
      id: workOrder.productId,
      q: sql<number>`sum(greatest(${workOrder.quantityMilli} - ${workOrder.producedMilli}, 0))::bigint`.mapWith(
        Number,
      ),
    })
    .from(workOrder)
    .where(
      and(
        eq(workOrder.orgId, orgId),
        inArray(workOrder.productId, ids),
        inArray(workOrder.status, OPEN),
      ),
    )
    .groupBy(workOrder.productId)
  const inProduction = new Map(making.map((m) => [m.id, m.q]))
  const hasBom = new Set(boms.map((b) => b.productId))
  return products
    .map(({ product: p, onHandMilli: have, onOrderMilli, requestedMilli }) => {
      const n = need.get(p.id)
      const making = inProduction.get(p.id) ?? 0
      const shortageMilli = Math.max(0, (n?.needMilli ?? 0) - have - onOrderMilli - making)
      return {
        productId: p.id,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        replenishment: p.replenishment,
        preferredSupplierId: p.preferredSupplierId,
        hasBom: hasBom.has(p.id),
        needMilli: n?.needMilli ?? 0,
        onHandMilli: have,
        onOrderMilli,
        requestedMilli,
        toRequestMilli: p.replenishment === "buy" ? Math.max(0, shortageMilli - requestedMilli) : 0,
        inProductionMilli: making,
        shortageMilli,
        workOrders: [...(n?.workOrders ?? [])],
        locationId: n?.locationId ?? "",
      }
    })
    .sort((a, b) => b.shortageMilli - a.shortageMilli || a.name.localeCompare(b.name))
}

/** Asks Purchasing (a purchase request, sent for approval) for bought materials that are short. */
export async function requestShortages(
  ctx: ProductionContext,
  opts: { workOrderIds?: string[] } = {},
) {
  return db.transaction((tx) => requestShortagesIn(tx, ctx, opts))
}

async function requestShortagesIn(
  tx: Tx,
  ctx: ProductionContext,
  opts: { workOrderIds?: string[]; releasedFor?: string },
) {
  await lockReplenishment(tx, ctx.orgId)
  const f = await getFeatures(ctx.orgId, tx)
  if (!f.modules.purchasing) throw conflict("Enable Purchasing before requesting materials.")
  const plan = (await materialsPlan(ctx.orgId, { ...opts, user: ctx.user }, tx)).filter(
    (p) => p.toRequestMilli > 0,
  )
  if (!plan.length) return null
  const r = await createRequest(
    ctx,
    {
      title: "Materials for production",
      reason: `Short for ${[...new Set(plan.flatMap((p) => p.workOrders))].join(", ")}.`,
      currency: f.business.currency as "USD",
      lines: plan.map((p) => ({
        productId: p.productId,
        quantity: String(p.toRequestMilli / 1000),
      })),
    },
    tx,
  )
  await submitRequest(ctx, r.id, { canManage: false }, tx)
  return r
}

/** Draft work orders for made materials (sub-assemblies) that are short. */
export async function planSubassemblies(ctx: ProductionContext) {
  return db.transaction(async (tx) => {
    await lockReplenishment(tx, ctx.orgId)
    const plan = (await materialsPlan(ctx.orgId, { user: ctx.user }, tx)).filter(
      (p) => p.shortageMilli > 0 && p.replenishment !== "buy" && p.hasBom,
    )
    const made: WorkOrder[] = []
    for (const p of plan) {
      made.push(
        await insertWorkOrder(tx, ctx.orgId, ctx.user.id, {
          productId: p.productId,
          quantityMilli: p.shortageMilli,
          locationId: p.locationId,
          dueOn: null,
          notes: `For ${p.workOrders.join(", ")}`,
          source: "planning",
        }),
      )
    }
    return made
  })
}

// ---------- Automatic work orders ----------

/** Where to make a product: where most of it is kept, else the first active location. */
async function homeLocation(t: Db, orgId: string, productId: string) {
  const [most] = await t
    .select({ id: stockLevel.locationId })
    .from(stockLevel)
    .innerJoin(location, eq(location.id, stockLevel.locationId))
    .where(and(eq(stockLevel.productId, productId), eq(location.status, "active")))
    .orderBy(desc(stockLevel.quantityMilli))
    .limit(1)
  if (most) return most.id
  const [first] = await t
    .select({ id: location.id })
    .from(location)
    .where(and(eq(location.orgId, orgId), eq(location.status, "active")))
    .orderBy(asc(location.createdAt))
    .limit(1)
  return first?.id ?? null
}

/**
 * A product made ahead, at its reorder point: a draft work order for the
 * suggested quantity, unless one is already open. Wired to `stock.low`.
 */
export async function workOrderForLowStock(orgId: string, productId: string) {
  if (!isUuid(productId)) return null
  return db.transaction(async (tx) => {
    await lockReplenishment(tx, orgId)
    const f = await getFeatures(orgId, tx)
    if (!f.modules.inventory || !f.modules.production || !f.production.autoWorkOrderOnLowStock)
      return null
    const [p] = await tx
      .select()
      .from(product)
      .where(and(eq(product.id, productId), eq(product.orgId, orgId)))
      .for("update")
    if (
      !p ||
      p.status !== "active" ||
      p.replenishment !== "make_to_stock" ||
      p.reorderPointMilli <= 0
    )
      return null
    const [open] = await tx
      .select({ id: workOrder.id })
      .from(workOrder)
      .where(and(eq(workOrder.productId, p.id), inArray(workOrder.status, OPEN)))
      .limit(1)
    if (open) return null
    const [b] = await tx
      .select({ id: bom.id })
      .from(bom)
      .where(and(eq(bom.productId, p.id), eq(bom.active, true)))
    if (!b) return null
    const have = (await onHandAt(tx, [p.id])).get(p.id) ?? 0
    if (have > p.reorderPointMilli) return null
    const loc = await homeLocation(tx, orgId, p.id)
    if (!loc) return null
    return insertWorkOrder(tx, orgId, null, {
      productId: p.id,
      quantityMilli: suggestedOrder(have, p.reorderPointMilli, p.reorderQtyMilli),
      locationId: loc,
      dueOn: null,
      notes: "Raised automatically at the reorder point.",
      source: "low_stock",
    })
  })
}

/**
 * A confirmed customer order: draft work orders for each line whose product
 * is made to order. One per line, even if this runs twice. Wired to `order.confirmed`.
 */
export async function workOrdersForSalesOrder(
  orgId: string,
  salesOrderId: string,
  actorId: string | null,
) {
  const f = await getFeatures(orgId)
  if (!f.modules.production || !f.production.workOrdersFromSalesOrders || !isUuid(salesOrderId))
    return []
  return db.transaction(async (tx) => {
    const [o] = await tx
      .select()
      .from(salesOrder)
      .where(and(eq(salesOrder.id, salesOrderId), eq(salesOrder.orgId, orgId)))
      .for("update")
    if (!o || o.status !== "confirmed") return []
    const lines = await tx
      .select({ l: salesOrderLine, p: product })
      .from(salesOrderLine)
      .innerJoin(product, eq(product.id, salesOrderLine.productId))
      .where(and(eq(salesOrderLine.orderId, o.id), eq(product.replenishment, "make_to_order")))
    const made: WorkOrder[] = []
    for (const { l, p } of lines) {
      const [exists] = await tx
        .select({ id: workOrder.id })
        .from(workOrder)
        .where(and(eq(workOrder.salesOrderLineId, l.id), sql`${workOrder.status} <> 'cancelled'`))
      if (exists) continue
      const [b] = await tx
        .select({ id: bom.id })
        .from(bom)
        .where(and(eq(bom.productId, p.id), eq(bom.active, true)))
      if (!b) continue
      const loc = o.locationId ?? (await homeLocation(tx, orgId, p.id))
      if (!loc) continue
      // The order row lock above serializes this; the unique index backs it up.
      made.push(
        await insertWorkOrder(tx, orgId, actorId, {
          productId: p.id,
          quantityMilli: l.quantityMilli,
          locationId: loc,
          dueOn: o.requestedOn,
          notes: `For ${o.number}`,
          source: "sales_order",
          salesOrderId: o.id,
          salesOrderLineId: l.id,
        }),
      )
    }
    return made
  })
}

/** Counts for the production overview. */
export async function productionSummary(orgId: string, user?: { id: string }) {
  const rows = await db
    .select({ status: workOrder.status, n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(workOrder)
    .where(
      and(
        eq(workOrder.orgId, orgId),
        siteFilter({ orgId, user }, "inventory.move", workOrder.locationId),
      ),
    )
    .groupBy(workOrder.status)
  const n = (s: string) => rows.find((r) => r.status === s)?.n ?? 0
  return {
    draft: n("draft"),
    released: n("released"),
    inProgress: n("in_progress"),
    completed: n("completed"),
  }
}
