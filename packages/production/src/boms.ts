import "server-only"

import { audit } from "@templates/audit"
import { db } from "@templates/db"
import { bom, bomComponent, bomOperation, location, product, user } from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import { getFeatures } from "@templates/features"
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm"

import { type BomInput, bomInputSchema } from "./definitions"
import {
  conflict,
  type Db,
  invalid,
  isUuid,
  notFound,
  ownProduct,
  type ProductionContext,
  parse,
} from "./shared"

type Costing = { costing: "materials" | "materials_labour" | "full"; overheadPercent: number }

export type CostRollup = {
  /** Per unit of the product, in cents (not rounded until shown). */
  materials: number
  labour: number
  overhead: number
  total: number
}

async function activeBom(t: Db, orgId: string, productId: string) {
  const [b] = await t
    .select({ recipe: bom, currency: product.currency })
    .from(bom)
    .innerJoin(product, eq(product.id, bom.productId))
    .where(and(eq(bom.orgId, orgId), eq(bom.productId, productId), eq(bom.active, true)))
  return b ? { ...b.recipe, currency: b.currency } : null
}

/**
 * What one unit costs to make, from the active recipe: materials (made
 * components roll up from their own recipes), plus labour and overhead as
 * the business's costing level says.
 */
export async function rollupCost(
  t: Db,
  orgId: string,
  productId: string,
  costing?: Costing,
  seen: Set<string> = new Set(),
): Promise<CostRollup | null> {
  const c = costing ?? (await getFeatures(orgId, t)).production
  const b = await activeBom(t, orgId, productId)
  if (!b || seen.has(productId)) return null
  seen.add(productId)
  const [comps, ops] = await Promise.all([
    t
      .select({ c: bomComponent, p: product })
      .from(bomComponent)
      .innerJoin(product, eq(product.id, bomComponent.componentId))
      .where(eq(bomComponent.bomId, b.id)),
    t.select().from(bomOperation).where(eq(bomOperation.bomId, b.id)),
  ])
  let materialsBatch = 0
  for (const { c: comp, p } of comps) {
    if (p.currency !== b.currency) return null
    const sub =
      p.replenishment !== "buy" ? await rollupCost(t, orgId, p.id, c, new Set(seen)) : null
    // A made input with an invalid nested recipe is not a bought component.
    if (!sub && p.replenishment !== "buy" && (await activeBom(t, orgId, p.id))) return null
    const unitCost = sub ? sub.total : p.costCents
    materialsBatch += ((comp.quantityMilli * (100 + comp.scrapPercent)) / 100 / 1000) * unitCost
  }
  const labourBatch = ops.reduce((n, o) => n + (o.minutes * o.labourRateCents) / 60, 0)
  const units = b.outputQtyMilli / 1000
  const materials = materialsBatch / units
  const labour = c.costing === "materials" ? 0 : labourBatch / units
  const overhead = c.costing === "full" ? ((materials + labour) * c.overheadPercent) / 100 : 0
  return { materials, labour, overhead, total: materials + labour + overhead }
}

/** True if `target` appears anywhere under `productId`'s active recipe. */
async function contains(
  t: Db,
  orgId: string,
  productId: string,
  target: string,
  seen = new Set<string>(),
): Promise<boolean> {
  if (seen.has(productId)) return false
  seen.add(productId)
  const b = await activeBom(t, orgId, productId)
  if (!b) return false
  const comps = await t
    .select({ id: bomComponent.componentId })
    .from(bomComponent)
    .where(eq(bomComponent.bomId, b.id))
  for (const c of comps) {
    if (c.id === target) return true
    if (await contains(t, orgId, c.id, target, seen)) return true
  }
  return false
}

/**
 * Saves a product's recipe as a new version and makes it the active one.
 * Work orders already made keep the recipe they were made with. A product
 * can't be in its own recipe, at any depth.
 */
export async function saveBom(ctx: ProductionContext, productId: string, input: BomInput) {
  const v = parse(bomInputSchema, input)
  const saved = await db.transaction(async (tx) => {
    const p = await ownProduct(tx, ctx.orgId, productId)
    // Serialize saves for this product, so versions never collide.
    await tx.select({ id: product.id }).from(product).where(eq(product.id, p.id)).for("update")
    const seen = new Set<string>()
    for (const [i, c] of v.components.entries()) {
      if (seen.has(c.componentId))
        throw invalid({ [`components.${i}.componentId`]: "This material is already listed" })
      seen.add(c.componentId)
      if (c.componentId === p.id)
        throw invalid({ [`components.${i}.componentId`]: "A product can't be made from itself" })
      const component = await ownProduct(
        tx,
        ctx.orgId,
        c.componentId,
        `components.${i}.componentId`,
      )
      if (component.currency !== p.currency)
        throw invalid({
          [`components.${i}.componentId`]: `Choose a material in the product currency (${p.currency})`,
        })
      if (await contains(tx, ctx.orgId, c.componentId, p.id))
        throw invalid({
          [`components.${i}.componentId`]: `This material is itself made with ${p.name}`,
        })
    }
    const [{ max } = { max: 0 }] = await tx
      .select({ max: sql<number>`coalesce(max(${bom.version}), 0)::int`.mapWith(Number) })
      .from(bom)
      .where(eq(bom.productId, p.id))
    await tx
      .update(bom)
      .set({ active: false })
      .where(and(eq(bom.productId, p.id), eq(bom.active, true)))
    const [b] = await tx
      .insert(bom)
      .values({
        orgId: ctx.orgId,
        productId: p.id,
        version: max + 1,
        outputQtyMilli: v.outputQty,
        notes: v.notes,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!b) throw new Error("insert failed")
    await tx.insert(bomComponent).values(
      v.components.map((c, position) => ({
        orgId: ctx.orgId,
        bomId: b.id,
        position,
        componentId: c.componentId,
        quantityMilli: c.quantity,
        scrapPercent: c.scrapPercent,
      })),
    )
    if (v.operations.length)
      await tx.insert(bomOperation).values(
        v.operations.map((o, position) => ({
          orgId: ctx.orgId,
          bomId: b.id,
          position,
          name: o.name,
          minutes: o.minutes,
          labourRateCents: o.labourRate,
        })),
      )
    // A product with a recipe is made, not bought.
    if (p.replenishment === "buy")
      await tx.update(product).set({ replenishment: "make_to_stock" }).where(eq(product.id, p.id))
    return { b, p }
  })
  await audit(ctx, "bom.saved", `Saved recipe v${saved.b.version} for ${saved.p.name}`, {
    target: { type: "product", id: productId },
  })
  return saved.b
}

/** Stops making a product from a recipe (no active version). */
export async function archiveBom(ctx: ProductionContext, productId: string) {
  if (!isUuid(productId)) throw notFound()
  const rows = await db
    .update(bom)
    .set({ active: false })
    .where(and(eq(bom.orgId, ctx.orgId), eq(bom.productId, productId), eq(bom.active, true)))
    .returning({ id: bom.id })
  if (!rows.length) throw conflict("This product has no active recipe.")
}

/** Products that are made (or have a recipe), with their recipe and unit cost. */
export async function listBoms(orgId: string) {
  const rows = await db
    .select({ p: product, b: bom })
    .from(product)
    .leftJoin(bom, and(eq(bom.productId, product.id), eq(bom.active, true)))
    .where(
      and(
        eq(product.orgId, orgId),
        eq(product.status, "active"),
        or(
          inArray(product.replenishment, ["make_to_stock", "make_to_order"]),
          sql`${bom.id} is not null`,
        ),
      ),
    )
    .orderBy(asc(product.name))
  const costing = (await getFeatures(orgId)).production
  const out = []
  for (const r of rows) {
    const comps = r.b
      ? await db
          .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
          .from(bomComponent)
          .where(eq(bomComponent.bomId, r.b.id))
      : []
    out.push({
      product: r.p,
      bom: r.b,
      components: comps[0]?.n ?? 0,
      cost: r.b ? await rollupCost(db, orgId, r.p.id, costing) : null,
    })
  }
  return out
}

/** A product's active recipe, its versions, and what a unit costs. */
export async function getBom(orgId: string, productId: string) {
  if (!isUuid(productId)) return null
  const [p] = await db
    .select()
    .from(product)
    .where(and(eq(product.id, productId), eq(product.orgId, orgId)))
  if (!p) return null
  const versions = await db
    .select({ b: bom, byName: user.name })
    .from(bom)
    .leftJoin(user, eq(user.id, bom.createdBy))
    .where(and(eq(bom.productId, p.id), eq(bom.orgId, orgId)))
    .orderBy(desc(bom.version))
  const active = versions.find((v) => v.b.active)?.b ?? null
  const [components, operations] = active
    ? await Promise.all([
        db
          .select({ c: bomComponent, p: product })
          .from(bomComponent)
          .innerJoin(product, eq(product.id, bomComponent.componentId))
          .where(eq(bomComponent.bomId, active.id))
          .orderBy(asc(bomComponent.position)),
        db
          .select()
          .from(bomOperation)
          .where(eq(bomOperation.bomId, active.id))
          .orderBy(asc(bomOperation.position)),
      ])
    : [[], []]
  return {
    product: p,
    active,
    versions: versions.map((v) => ({ ...v.b, byName: v.byName })),
    components: components.map(({ c, p: cp }) => ({
      ...c,
      name: cp.name,
      sku: cp.sku,
      unit: cp.unit,
      costCents: cp.costCents,
      replenishment: cp.replenishment,
    })),
    operations,
    cost: active ? await rollupCost(db, orgId, p.id) : null,
  }
}

/** What the work order and recipe forms choose from. */
export async function productionOptions(orgId: string, actor?: { id: string }) {
  const [products, withBom, locations] = await Promise.all([
    db
      .select({ id: product.id, name: product.name, sku: product.sku, unit: product.unit })
      .from(product)
      .where(and(eq(product.orgId, orgId), eq(product.status, "active")))
      .orderBy(asc(product.name)),
    db
      .select({ productId: bom.productId })
      .from(bom)
      .where(and(eq(bom.orgId, orgId), eq(bom.active, true))),
    db
      .select({ id: location.id, name: location.name })
      .from(location)
      .where(
        and(
          eq(location.orgId, orgId),
          eq(location.status, "active"),
          siteFilter({ orgId, user: actor }, "inventory.move", location.id),
        ),
      )
      .orderBy(asc(location.name)),
  ])
  const made = new Set(withBom.map((b) => b.productId))
  return { materials: products, makeable: products.filter((p) => made.has(p.id)), locations }
}
