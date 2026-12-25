import "server-only"

import { randomUUID } from "node:crypto"
import { ReviewPending, retailReview } from "@templates/approvals"
import { audit } from "@templates/audit"
import { integrationEnabled } from "@templates/core/modules"
import { db, type RecordExtension, tableOrder, writeRecord } from "@templates/db"
import { type CreationKey, createItemOnce } from "@templates/db/creation"
import { customer, location, product, stockLevel, stockMovement, user } from "@templates/db/schema"
import { type ScopedOrg, scopedAccess, siteFilter } from "@templates/db/scope"
import { dispatchPending, emit, subscribe } from "@templates/events"
import { getFeatures } from "@templates/features"
import { membersWithRole, notify } from "@templates/notifications"
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { z } from "zod"

import {
  type CountInput,
  countInputSchema,
  fieldErrors,
  formatQuantity,
  type IssueInput,
  issueInputSchema,
  KIND_LABELS,
  type LocationInput,
  locationInputSchema,
  type MovementFilter,
  type MovementKind,
  movementFilterSchema,
  type ProductFilter,
  type ProductInput,
  productFilterSchema,
  productInputSchema,
  type ReceiveInput,
  receiveInputSchema,
  stockValue,
  type TransferInput,
  transferInputSchema,
} from "./definitions"

export type InventoryContext = { orgId: string; user: { id: string; name: string; email: string } }

export class InventoryError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export const PAGE_SIZE = 25

const isUuid = (s: string) => z.uuid().safeParse(s).success
const notFound = () => new InventoryError("Not found", 404)
const invalid = (fieldErrors: Record<string, string>) =>
  new InventoryError("Please fix the highlighted fields.", 400, fieldErrors)

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (!r.success) throw invalid(fieldErrors(r.error))
  return r.data
}

const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
const pgCode = (e: unknown): string | undefined => {
  const err = e as { code?: string; cause?: unknown } | null
  return err?.code ?? (err?.cause ? pgCode(err.cause) : undefined)
}

// ---------- Lookups (scoped to ctx.orgId) ----------

async function ownProduct(ctx: ScopedOrg, id: string) {
  if (!isUuid(id)) throw notFound()
  const [row] = await db
    .select()
    .from(product)
    .where(and(eq(product.id, id), eq(product.orgId, ctx.orgId)))
  if (!row) throw notFound()
  return row
}

async function ownLocation(ctx: ScopedOrg, id: string, field = "locationId") {
  const [row] = isUuid(id)
    ? await db
        .select()
        .from(location)
        .where(
          and(
            eq(location.id, id),
            eq(location.orgId, ctx.orgId),
            siteFilter(ctx, "inventory.read", location.id),
          ),
        )
    : []
  if (!row) throw invalid({ [field]: "Choose a location from the list" })
  return row
}

// ---------- Products ----------

/** Total on hand per product, across all locations. */
function levelsFor(ctx: ScopedOrg) {
  const onHand = db
    .select({
      productId: stockLevel.productId,
      qty: sql<number>`sum(${stockLevel.quantityMilli})`.as("qty"),
    })
    .from(stockLevel)
    .where(
      and(
        eq(stockLevel.orgId, ctx.orgId),
        siteFilter(ctx, "inventory.read", stockLevel.locationId),
      ),
    )
    .groupBy(stockLevel.productId)
    .as("on_hand")
  const onHandQty = sql<number>`coalesce(${onHand.qty}, 0)::bigint`.mapWith(Number)
  return { onHand, onHandQty }
}

export function listProducts(ctx: ScopedOrg, f: ProductFilter = {}) {
  return productRows(ctx, f, PAGE_SIZE)
}

/** Same filters and site-scoped quantities as the list, without its page window. */
export function exportProducts(ctx: ScopedOrg, f: ProductFilter = {}, ids?: string[]) {
  return productRows(ctx, { ...f, page: 1 }, 10_000, ids)
}

async function productRows(ctx: ScopedOrg, f: ProductFilter, limit: number, ids?: string[]) {
  const { onHand, onHandQty } = levelsFor(ctx)
  const filter = productFilterSchema.parse(f)
  const where: SQL[] = [eq(product.orgId, ctx.orgId), eq(product.status, filter.status)]
  if (ids) where.push(inArray(product.id, ids))
  if (filter.category) where.push(eq(product.category, filter.category))
  if (filter.q) {
    const term = likeTerm(filter.q)
    const search = or(
      ilike(product.name, term),
      ilike(product.sku, term),
      ilike(product.barcode, term),
    )
    if (search) where.push(search)
  }
  if (filter.stock === "out") where.push(sql`coalesce(${onHand.qty}, 0) <= 0`)
  if (filter.stock === "low")
    where.push(
      sql`${product.reorderPointMilli} > 0 and coalesce(${onHand.qty}, 0) > 0 and coalesce(${onHand.qty}, 0) <= ${product.reorderPointMilli}`,
    )
  const base = db
    .select({
      id: product.id,
      sku: product.sku,
      barcode: product.barcode,
      description: product.description,
      replenishment: product.replenishment,
      name: product.name,
      category: product.category,
      unit: product.unit,
      currency: product.currency,
      costCents: product.costCents,
      priceCents: product.priceCents,
      reorderPointMilli: product.reorderPointMilli,
      reorderQtyMilli: product.reorderQtyMilli,
      status: product.status,
      onHandMilli: onHandQty,
    })
    .from(product)
    .leftJoin(onHand, eq(onHand.productId, product.id))
    .where(and(...where))
  const [rows, [total]] = await Promise.all([
    base
      .orderBy(
        ...tableOrder(
          filter.sort,
          {
            name: product.name,
            category: product.category,
            quantity: onHandQty,
            price: product.priceCents,
          },
          asc(product.name),
          asc(product.id),
        ),
      )
      .limit(limit)
      .offset((filter.page - 1) * limit),
    db
      .select({ n: count() })
      .from(product)
      .leftJoin(onHand, eq(onHand.productId, product.id))
      .where(and(...where)),
  ])
  return { rows, total: total?.n ?? 0, page: filter.page, pageSize: limit, filter }
}

export async function productCategories(ctx: ScopedOrg) {
  const rows = await db
    .selectDistinct({ category: product.category })
    .from(product)
    .where(and(eq(product.orgId, ctx.orgId), sql`${product.category} is not null`))
    .orderBy(asc(product.category))
    .limit(200)
  return rows.map((r) => r.category as string)
}

export async function getProduct(ctx: ScopedOrg, id: string) {
  const p = await ownProduct(ctx, id)
  const author = user
  const [levels, movements] = await Promise.all([
    db
      .select({
        locationId: location.id,
        locationName: location.name,
        movable: sql<boolean>`${siteFilter(ctx, "inventory.move", location.id)}`,
        movementVersion: sql<number>`(select count(*) from ${stockMovement}
          where ${stockMovement.orgId} = ${ctx.orgId} and ${stockMovement.productId} = ${p.id}
          and ${stockMovement.locationId} = ${location.id})`.mapWith(Number),
        countable: sql<boolean>`${siteFilter(ctx, "inventory.request", location.id)}`,
        locationStatus: location.status,
        quantityMilli: sql<number>`coalesce(${stockLevel.quantityMilli}, 0)::bigint`.mapWith(
          Number,
        ),
      })
      .from(location)
      .leftJoin(
        stockLevel,
        and(eq(stockLevel.locationId, location.id), eq(stockLevel.productId, p.id)),
      )
      .where(
        and(
          eq(location.orgId, ctx.orgId),
          siteFilter(ctx, "inventory.read", location.id),
          or(eq(location.status, "active"), sql`${stockLevel.quantityMilli} > 0`),
        ),
      )
      .orderBy(asc(location.name)),
    db
      .select({
        id: stockMovement.id,
        kind: stockMovement.kind,
        quantityMilli: stockMovement.quantityMilli,
        balanceAfterMilli: stockMovement.balanceAfterMilli,
        reason: stockMovement.reason,
        reference: stockMovement.reference,
        note: stockMovement.note,
        createdAt: stockMovement.createdAt,
        locationName: location.name,
        byName: author.name,
      })
      .from(stockMovement)
      .innerJoin(location, eq(location.id, stockMovement.locationId))
      .leftJoin(author, eq(author.id, stockMovement.createdBy))
      .where(
        and(
          eq(stockMovement.productId, p.id),
          eq(stockMovement.orgId, ctx.orgId),
          siteFilter(ctx, "inventory.read", stockMovement.locationId),
        ),
      )
      .orderBy(desc(stockMovement.createdAt))
      .limit(100),
  ])
  const total = levels.reduce((s, l) => s + l.quantityMilli, 0)
  return { product: p, levels, movements, onHandMilli: total }
}

async function saveProduct(
  ctx: InventoryContext,
  id: string | null,
  input: ProductInput,
  extend?: RecordExtension,
  key?: CreationKey,
) {
  const { cost, price, reorderPoint, reorderQty, ...v } = parse(productInputSchema, input)
  if (v.preferredSupplierId) {
    if (!(await getFeatures(ctx.orgId)).modules.purchasing)
      throw invalid({ preferredSupplierId: "Purchasing is unavailable" })
    const [s] = await db
      .select({ isSupplier: customer.isSupplier })
      .from(customer)
      .where(and(eq(customer.id, v.preferredSupplierId), eq(customer.orgId, ctx.orgId)))
    if (!s?.isSupplier) throw invalid({ preferredSupplierId: "Choose a supplier from the list" })
  }
  const values = {
    ...v,
    costCents: cost,
    priceCents: price,
    reorderPointMilli: reorderPoint,
    reorderQtyMilli: reorderQty,
  }
  try {
    if (id) {
      if (!v.sku) throw invalid({ sku: "Keep the existing SKU or enter a replacement." })
      const before = await ownProduct(ctx, id)
      const row = await writeRecord(async (conn) => {
        const [row] = await conn
          .update(product)
          .set(values)
          .where(and(eq(product.id, id), eq(product.orgId, ctx.orgId)))
          .returning()
        if (!row) throw notFound()
        return row
      }, extend)
      if (before.sku !== row.sku)
        await audit(ctx, "product.sku_changed", `Changed SKU from ${before.sku} to ${row.sku}`, {
          target: { type: "product", id },
        })
      return row
    }
    const { row, replayed } = await createItemOnce(
      ctx,
      key,
      ["product", input],
      async (conn) => {
        const [row] = await conn
          .insert(product)
          .values({ ...values, orgId: ctx.orgId })
          .returning()
        if (!row) throw new Error("insert failed")
        return row
      },
      async (tx, id) =>
        (
          await tx
            .select()
            .from(product)
            .where(and(eq(product.orgId, ctx.orgId), eq(product.id, id)))
        )[0],
      extend,
    )
    if (!replayed)
      await audit(ctx, "product.created", `Added product ${row.sku} ${row.name}`, {
        target: { type: "product", id: row.id },
      })
    return row
  } catch (e) {
    if (pgCode(e) === "23505") throw invalid({ sku: "Another product already uses this SKU" })
    throw e
  }
}

export const createProduct = (
  ctx: InventoryContext,
  input: ProductInput,
  extend?: RecordExtension,
  key?: CreationKey,
) => saveProduct(ctx, null, input, extend, key)
export const updateProduct = (
  ctx: InventoryContext,
  id: string,
  input: ProductInput,
  extend?: RecordExtension,
) => saveProduct(ctx, id, input, extend)

export async function setProductStatus(
  ctx: InventoryContext,
  id: string,
  status: "active" | "archived",
) {
  const p = await ownProduct(ctx, id)
  if (p.status === status) return
  await db
    .update(product)
    .set({ status })
    .where(and(eq(product.id, id), eq(product.orgId, ctx.orgId)))
  await audit(
    ctx,
    `product.${status === "archived" ? "archived" : "restored"}`,
    `${status === "archived" ? "Archived" : "Restored"} ${p.sku}`,
    {
      target: { type: "product", id },
    },
  )
}

/** Change exactly the selected page rows or none. Reject stale and out-of-scope selections. */
export async function changeProductStatuses(
  ctx: InventoryContext,
  ids: string[],
  archived: boolean,
) {
  const selection = z.array(z.uuid()).min(1).max(PAGE_SIZE).safeParse(ids)
  if (!selection.success || typeof archived !== "boolean" || new Set(ids).size !== ids.length)
    throw new InventoryError("Select up to 25 different products.", 400)
  const status = archived ? "archived" : "active"
  const changed = await db.transaction(async (tx) => {
    const rows = await tx
      .update(product)
      .set({ status })
      .where(
        and(
          eq(product.orgId, ctx.orgId),
          inArray(product.id, ids),
          eq(product.status, archived ? "active" : "archived"),
        ),
      )
      .returning({ id: product.id, sku: product.sku })
    if (rows.length !== ids.length)
      throw new InventoryError(
        "The selection changed. Refresh the list and select the products again.",
        409,
      )
    return rows
  })
  await Promise.all(
    changed.map((p) =>
      audit(
        ctx,
        `product.${archived ? "archived" : "restored"}`,
        `${archived ? "Archived" : "Restored"} ${p.sku}`,
        {
          target: { type: "product", id: p.id },
        },
      ),
    ),
  )
  return changed.length
}

/** Only products with no stock history can be deleted; archive the rest. */
export async function deleteProduct(ctx: InventoryContext, id: string) {
  const p = await ownProduct(ctx, id)
  const [m] = await db
    .select({ n: count() })
    .from(stockMovement)
    .where(eq(stockMovement.productId, p.id))
  if ((m?.n ?? 0) > 0)
    throw new InventoryError("This product has stock history. Archive it instead.", 409)
  try {
    await db.delete(product).where(and(eq(product.id, id), eq(product.orgId, ctx.orgId)))
  } catch (e) {
    // Another module (e.g. an order line) still refers to this product.
    if (pgCode(e) === "23503")
      throw new InventoryError("This product is used on orders. Archive it instead.", 409)
    throw e
  }
  await audit(ctx, "product.deleted", `Deleted product ${p.sku}`, {
    target: { type: "product", id },
  })
}

// ---------- Locations ----------

export async function listLocations(ctx: ScopedOrg, opts: { includeArchived?: boolean } = {}) {
  return db
    .select({
      businessRef: location.businessRef,
      id: location.id,
      name: location.name,
      address: location.address,
      addressBook: location.addressBook,
      status: location.status,
      products: sql<number>`count(${stockLevel.productId}) filter (where ${stockLevel.quantityMilli} > 0)::int`,
      units: sql<number>`coalesce(sum(${stockLevel.quantityMilli}), 0)::bigint`.mapWith(Number),
    })
    .from(location)
    .leftJoin(stockLevel, eq(stockLevel.locationId, location.id))
    .where(
      and(
        eq(location.orgId, ctx.orgId),
        siteFilter(ctx, "inventory.read", location.id),
        opts.includeArchived ? undefined : eq(location.status, "active"),
      ),
    )
    .groupBy(location.id)
    .orderBy(asc(location.status), asc(location.name))
}

export async function createLocation(ctx: InventoryContext, input: LocationInput) {
  const v = parse(locationInputSchema, input)
  try {
    const [row] = await db
      .insert(location)
      .values({ ...v, orgId: ctx.orgId })
      .returning()
    if (!row) throw new Error("insert failed")
    await audit(ctx, "location.created", `Added location ${row.name}`, {
      target: { type: "location", id: row.id },
    })
    return row
  } catch (e) {
    if (pgCode(e) === "23505") throw invalid({ name: "You already have a location with this name" })
    throw e
  }
}

export async function updateLocation(ctx: InventoryContext, id: string, input: LocationInput) {
  const before = await ownLocation(ctx, id)
  const v = parse(locationInputSchema, input)
  if (!v.addressBook && v.address !== before.address) v.addressBook = []
  try {
    const [row] = await db
      .update(location)
      .set(v)
      .where(and(eq(location.id, id), eq(location.orgId, ctx.orgId)))
      .returning()
    return row
  } catch (e) {
    if (pgCode(e) === "23505") throw invalid({ name: "You already have a location with this name" })
    throw e
  }
}

/** A location can be archived once it's empty, so no stock is ever hidden. */
export async function setLocationStatus(
  ctx: InventoryContext,
  id: string,
  status: "active" | "archived",
) {
  const loc = await ownLocation(ctx, id)
  if (loc.status === status) return
  if (status === "archived") {
    const [held] = await db
      .select({ n: count() })
      .from(stockLevel)
      .where(and(eq(stockLevel.locationId, id), sql`${stockLevel.quantityMilli} > 0`))
    if ((held?.n ?? 0) > 0)
      throw new InventoryError("Move or count out the stock here before archiving it.", 409)
  }
  await db
    .update(location)
    .set({ status })
    .where(and(eq(location.id, id), eq(location.orgId, ctx.orgId)))
  await audit(
    ctx,
    `location.${status === "archived" ? "archived" : "restored"}`,
    `${status === "archived" ? "Archived" : "Restored"} location ${loc.name}`,
    {
      target: { type: "location", id },
    },
  )
}

// ---------- Moving stock ----------

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

type Move = {
  movementId?: string
  productId: string
  locationId: string
  kind: MovementKind
  delta: number
  reason?: string | null
  reference?: string | null
  note?: string | null
  unitCostCents?: number | null
  transferId?: string | null
}

/** Reorder points apply across all locations. Lock products in one order before
 * touching levels, including both inputs and outputs of a production batch.
 * NO KEY UPDATE still allows foreign-key references from other transactions. */
export async function lockStockProducts(tx: Tx, orgId: string, ids: string[]) {
  const rows = await tx
    .select()
    .from(product)
    .where(and(eq(product.orgId, orgId), inArray(product.id, ids)))
    .orderBy(asc(product.id))
    .for("no key update")
  if (rows.length !== new Set(ids).size) throw notFound()
  return rows
}

/** Locks the level row (creating it at 0 if needed) and returns the quantity. */
async function lockLevel(tx: Tx, orgId: string, productId: string, locationId: string) {
  await tx
    .insert(stockLevel)
    .values({ orgId, productId, locationId, quantityMilli: 0 })
    .onConflictDoNothing()
  const [lvl] = await tx
    .select({ qty: stockLevel.quantityMilli })
    .from(stockLevel)
    .where(and(eq(stockLevel.productId, productId), eq(stockLevel.locationId, locationId)))
    .for("update")
  return lvl?.qty ?? 0
}

/** Applies one movement to a locked level. Refuses to go below zero. */
async function apply(
  tx: Tx,
  ctx: InventoryContext,
  m: Move,
  current: number,
  unit: string,
  field = "quantity",
) {
  const next = current + m.delta
  if (next < 0) throw invalid({ [field]: `Only ${formatQuantity(current, unit)} on hand there` })
  const updated = await tx
    .update(stockLevel)
    .set({ quantityMilli: next })
    .where(
      and(
        eq(stockLevel.productId, m.productId),
        eq(stockLevel.locationId, m.locationId),
        lte(stockLevel.reservedMilli, next),
      ),
    )
    .returning({ id: stockLevel.productId })
  if (!updated.length)
    throw new InventoryError(
      "This stock is reserved for production. Release the reservation first.",
      409,
    )
  const [row] = await tx
    .insert(stockMovement)
    .values({
      orgId: ctx.orgId,
      id: m.movementId,
      productId: m.productId,
      locationId: m.locationId,
      kind: m.kind,
      quantityMilli: m.delta,
      balanceAfterMilli: next,
      reason: m.reason ?? null,
      reference: m.reference ?? null,
      note: m.note ?? null,
      unitCostCents: m.unitCostCents ?? null,
      transferId: m.transferId ?? null,
      createdBy: ctx.user.id,
    })
    .returning()
  return row
}

async function totalOnHand(productId: string, t: Tx | typeof db = db) {
  const [r] = await t
    .select({
      qty: sql<number>`coalesce(sum(${stockLevel.quantityMilli}), 0)::bigint`.mapWith(Number),
    })
    .from(stockLevel)
    .where(eq(stockLevel.productId, productId))
  return r?.qty ?? 0
}

type LowCandidate = { productId: string; eventId: string | null }

/** The product is locked and this movement is already reflected in the total. */
async function recordCrossing(
  tx: Tx,
  ctx: InventoryContext,
  p: ReorderItem,
  movement: { id: string; quantityMilli: number } | undefined,
): Promise<LowCandidate> {
  const result: LowCandidate = { productId: p.id, eventId: null }
  if (!movement || movement.quantityMilli >= 0 || p.reorderPointMilli <= 0) return result
  const after = await totalOnHand(p.id, tx)
  const before = after - movement.quantityMilli
  if (before > p.reorderPointMilli && after <= p.reorderPointMilli) {
    result.eventId = await emit(tx, {
      orgId: ctx.orgId,
      type: "stock.low",
      payload: {
        movementId: movement.id,
        productId: p.id,
        onHand: after,
        reorderPoint: p.reorderPointMilli,
      },
      ref: { type: "product", id: p.id },
      actorId: ctx.user.id,
    })
  }
  return result
}

const ALERT = "inventory.low-stock-alert"
const REORDER = "inventory.reorder-task"

/** Also registered by the host's recovery worker. Old events were notified before emission. */
export function registerStockAlerts() {
  subscribe(
    ALERT,
    "stock.low",
    async ({ id, orgId, payload }) => {
      if (!payload.movementId || !(await getFeatures(orgId)).modules.inventory) return
      const [p] = await db
        .select()
        .from(product)
        .where(and(eq(product.orgId, orgId), eq(product.id, payload.productId)))
      if (
        !p ||
        p.status !== "active" ||
        p.reorderPointMilli <= 0 ||
        (await totalOnHand(p.id)) > p.reorderPointMilli
      )
        return
      const after = payload.onHand
      await notify({
        eventId: id,
        orgId,
        to: await membersWithRole(orgId, ["owner", "admin"]),
        type: "stock.low",
        title:
          after <= 0
            ? `Out of stock: ${p.name}`
            : `Low stock: ${p.name} (${formatQuantity(after, p.unit)} left)`,
        body: `${p.sku} is at or below its reorder point of ${formatQuantity(payload.reorderPoint, p.unit)}.`,
        link: `/inventory/${p.id}`,
      })
    },
    async (e) => (await getFeatures(e.orgId)).modules.inventory,
  )
  subscribe(
    REORDER,
    "stock.low",
    async ({ orgId, payload }) => {
      if (payload.movementId) await syncReorderTasks({ orgId }, [payload.productId])
    },
    async (e) => integrationEnabled((await getFeatures(e.orgId)).modules, "inventory.reorders"),
  )
}

type ReorderItem = {
  id: string
  name: string
  unit: string
  reorderPointMilli: number
  reorderQtyMilli?: number
}
type ReorderHandler = (ctx: ScopedOrg, item: ReorderItem, onHand: number) => Promise<void>
let reorderHandler: ReorderHandler | undefined

/** Installed by a host that also provides Tasks. No handler means no follow-up work. */
export function connectReorders(handler: ReorderHandler) {
  reorderHandler = handler
}

async function syncReorderTask(ctx: ScopedOrg, p: ReorderItem & { status: string }) {
  if (
    !reorderHandler ||
    !integrationEnabled((await getFeatures(ctx.orgId)).modules, "inventory.reorders")
  )
    return
  // Delayed events should close rather than reopen a task for an archived product.
  if (p.status !== "active") return reorderHandler(ctx, { ...p, reorderPointMilli: 0 }, 0)
  await reorderHandler(ctx, p, await totalOnHand(p.id))
}

/** Re-checks reorder tasks after stock came back (a delivery, a refund put back on the shelf). */
export async function syncReorderTasks(ctx: ScopedOrg, productIds: string[]) {
  if (!reorderHandler) return
  const ids = [...new Set(productIds)].filter(isUuid)
  if (!ids.length) return
  const rows = await db
    .select()
    .from(product)
    .where(and(eq(product.orgId, ctx.orgId), inArray(product.id, ids)))
  for (const p of rows) await syncReorderTask(ctx, p)
}

async function activeProduct(ctx: ScopedOrg, productId: string) {
  const p = await ownProduct(ctx, productId)
  if (p.status !== "active")
    throw new InventoryError("This product is archived. Restore it to move stock.", 409)
  return p
}

function activeLocation(loc: { status: string }, field = "locationId") {
  if (loc.status !== "active") throw invalid({ [field]: "That location is archived" })
}

async function requireMove(ctx: InventoryContext, locationId: string) {
  if (!(await scopedAccess(ctx, "inventory.move", locationId)).allowed)
    throw new InventoryError("You cannot move stock at this location.", 403)
}

export async function receiveStock(ctx: InventoryContext, productId: string, input: ReceiveInput) {
  const p = await activeProduct(ctx, productId)
  const v = parse(receiveInputSchema, input)
  await requireMove(ctx, v.locationId)
  activeLocation(await ownLocation(ctx, v.locationId))
  const movement = await db.transaction(async (tx) => {
    await lockStockProducts(tx, ctx.orgId, [p.id])
    const current = await lockLevel(tx, ctx.orgId, p.id, v.locationId)
    return apply(
      tx,
      ctx,
      {
        productId: p.id,
        locationId: v.locationId,
        kind: "receive",
        delta: v.quantity,
        reference: v.reference,
        note: v.note,
        unitCostCents: v.unitCost,
      },
      current,
      p.unit,
    )
  })
  await syncReorderTask(ctx, p)
  return movement
}

export async function issueStock(ctx: InventoryContext, productId: string, input: IssueInput) {
  const p = await ownProduct(ctx, productId)
  const v = parse(issueInputSchema, input)
  await requireMove(ctx, v.locationId)
  await ownLocation(ctx, v.locationId)
  const low: LowCandidate[] = []
  const movement = await db.transaction(async (tx) => {
    const [locked] = await lockStockProducts(tx, ctx.orgId, [p.id])
    const current = await lockLevel(tx, ctx.orgId, p.id, v.locationId)
    const row = await apply(
      tx,
      ctx,
      {
        productId: p.id,
        locationId: v.locationId,
        kind: "issue",
        delta: -v.quantity,
        reason: v.reason,
        reference: v.reference,
        note: v.note,
      },
      current,
      p.unit,
    )
    low.push(await recordCrossing(tx, ctx, locked!, row))
    return row
  })
  await sendLowStockAlerts(ctx, low)
  return movement
}

/** Moves stock between two locations as one transaction: both sides or neither. */
export async function transferStock(
  ctx: InventoryContext,
  productId: string,
  input: TransferInput,
) {
  const p = await activeProduct(ctx, productId)
  const v = parse(transferInputSchema, input)
  const [, to] = await Promise.all([
    ownLocation(ctx, v.fromLocationId, "fromLocationId"),
    ownLocation(ctx, v.toLocationId, "toLocationId"),
  ])
  await requireMove(ctx, v.fromLocationId)
  await requireMove(ctx, v.toLocationId)
  activeLocation(to, "toLocationId")
  const transferId = randomUUID()
  return db.transaction(async (tx) => {
    await lockStockProducts(tx, ctx.orgId, [p.id])
    // Lock both rows in a fixed order so two opposite transfers can't deadlock.
    const ids = [v.fromLocationId, v.toLocationId].sort()
    const locked = new Map<string, number>()
    for (const loc of ids) locked.set(loc, await lockLevel(tx, ctx.orgId, p.id, loc))
    const out = await apply(
      tx,
      ctx,
      {
        productId: p.id,
        locationId: v.fromLocationId,
        kind: "transfer_out",
        delta: -v.quantity,
        note: v.note,
        transferId,
      },
      locked.get(v.fromLocationId) ?? 0,
      p.unit,
    )
    const into = await apply(
      tx,
      ctx,
      {
        productId: p.id,
        locationId: v.toLocationId,
        kind: "transfer_in",
        delta: v.quantity,
        note: v.note,
        transferId,
      },
      locked.get(v.toLocationId) ?? 0,
      p.unit,
    )
    return { out, into, transferId }
  })
}

/**
 * Records a stock count: sets on hand to what was counted, writing the
 * difference to the ledger (even zero, as proof the count happened).
 * Callers check `inventory: ["adjust"]`.
 */
export async function countStock(
  ctx: InventoryContext,
  productId: string,
  input: CountInput,
  reviewId?: string,
) {
  const p = await ownProduct(ctx, productId)
  const v = parse(countInputSchema, input)
  if (
    !(await scopedAccess(ctx, reviewId ? "inventory.execute" : "inventory.request", v.locationId))
      .allowed
  )
    throw new InventoryError("This count is outside your assignment.", 403)
  const loc = await ownLocation(ctx, v.locationId)
  const low: LowCandidate[] = []
  const movement = await db.transaction(async (tx) => {
    const [locked] = await lockStockProducts(tx, ctx.orgId, [p.id])
    const current = await lockLevel(tx, ctx.orgId, p.id, v.locationId)
    // Equal balances can hide intervening issues and receipts. The ledger is append-only.
    const [history] = await tx
      .select({ version: count() })
      .from(stockMovement)
      .where(
        and(
          eq(stockMovement.orgId, ctx.orgId),
          eq(stockMovement.productId, p.id),
          eq(stockMovement.locationId, v.locationId),
        ),
      )
    if (v.expectedVersion !== undefined && history?.version !== v.expectedVersion)
      throw new InventoryError(
        "Stock moved at this location. Reload the product and count again.",
        409,
      )
    if (current !== v.counted || reviewId) {
      const pending = await retailReview(
        tx,
        ctx,
        {
          docType: "stock_variance",
          docId: p.id,
          link: "/inventory/" + p.id,
          title: `Count ${p.sku} at ${loc.name}: ${formatQuantity(current, p.unit)} → ${formatQuantity(v.counted, p.unit)}${v.note ? " · " + v.note : ""}`,
          amountCents: stockValue(Math.abs(v.counted - current), p.costCents),
          currency: p.currency,
          retailPayload: {
            version: history?.version ?? 0,
            locationId: v.locationId,
            current,
            counted: v.counted,
            cost: p.costCents,
            note: v.note,
          },
        },
        reviewId,
      )
      if (pending) return pending
    }
    const row = await apply(
      tx,
      ctx,
      {
        movementId: reviewId,
        productId: p.id,
        locationId: v.locationId,
        kind: "count",
        delta: v.counted - current,
        note: v.note,
      },
      current,
      p.unit,
    )
    low.push(await recordCrossing(tx, ctx, locked!, row))
    return row
  })
  if (movement instanceof ReviewPending) throw movement
  if (movement && movement.quantityMilli !== 0)
    await audit(
      ctx,
      "stock.counted",
      `Counted ${p.sku}: ${movement.quantityMilli > 0 ? "+" : ""}${formatQuantity(movement.quantityMilli, p.unit)}`,
      {
        target: { type: "product", id: p.id },
        metadata: { locationId: v.locationId, delta: movement.quantityMilli },
      },
    )
  await sendLowStockAlerts(ctx, low)
  return movement
}

/**
 * Issues several products from one location in a single transaction: all or
 * nothing. Pass `tx` to make it part of a bigger transaction (an order being
 * fulfilled). Throws InventoryError with `product:<id>` field errors listing
 * every short product. Call `sendLowStockAlerts` with the result after commit.
 */
export async function issueMany(
  ctx: InventoryContext,
  input: {
    locationId: string
    items: { productId: string; quantityMilli: number }[]
    /** A single-item issue can share its immutable movement ID with a source cost. */
    movementId?: string
    reason: IssueInput["reason"]
    reference?: string | null
    note?: string | null
  },
  tx?: Tx,
) {
  const run = async (t: Tx) => {
    const loc = await ownLocationTx(t, ctx, input.locationId)
    // Merge repeated products and lock in a fixed order so concurrent calls can't deadlock.
    const want = new Map<string, number>()
    for (const i of input.items) {
      if (!Number.isInteger(i.quantityMilli) || i.quantityMilli <= 0)
        throw invalid({ quantity: "Quantities must be more than zero" })
      want.set(i.productId, (want.get(i.productId) ?? 0) + i.quantityMilli)
    }
    const ids = [...want.keys()].sort()
    if (input.movementId && ids.length !== 1)
      throw invalid({ items: "A movement ID requires one product." })
    if (!ids.length) return { movements: [], low: [] as LowCandidate[] }
    const products = await lockStockProducts(t, ctx.orgId, ids)
    const byId = new Map(products.map((p) => [p.id, p]))
    const current = new Map<string, number>()
    for (const id of ids) current.set(id, await lockLevel(t, ctx.orgId, id, loc.id))
    const short: Record<string, string> = {}
    for (const id of ids) {
      const have = current.get(id) ?? 0
      const p = byId.get(id)
      if (have < (want.get(id) ?? 0))
        short[`product:${id}`] =
          `Only ${formatQuantity(have, p?.unit)} of ${p?.name} at ${loc.name}`
    }
    if (Object.keys(short).length) throw invalid(short)

    const movements = []
    for (const id of ids) {
      const p = byId.get(id)
      movements.push(
        await apply(
          t,
          ctx,
          {
            productId: id,
            locationId: loc.id,
            kind: "issue",
            movementId: input.movementId,
            unitCostCents: input.reason === "used" ? p?.costCents : null,
            delta: -(want.get(id) ?? 0),
            reason: input.reason,
            reference: input.reference,
            note: input.note,
          },
          current.get(id) ?? 0,
          p?.unit ?? "",
        ),
      )
    }
    const low: LowCandidate[] = []
    for (const movement of movements) {
      if (movement) low.push(await recordCrossing(t, ctx, byId.get(movement.productId)!, movement))
    }
    return { movements, low }
  }
  return tx ? run(tx) : db.transaction(run)
}

/**
 * Puts several products back at one location (a customer return) in one
 * transaction. Pass `tx` to make it part of a bigger one (a refund). Archived
 * products can still come back: the stock is real.
 */
/**
 * Puts purchased goods into stock at their cost, in one transaction (pass
 * `tx` to join a bigger one). Updates each product's cost to the latest
 * purchase cost when the currency matches. Call `syncReorderTasks` after commit.
 */
export async function receiveMany(
  ctx: InventoryContext,
  input: {
    locationId: string
    items: { productId: string; quantityMilli: number; unitCostCents: number; currency: string }[]
    reference?: string | null
    note?: string | null
    /** Set each product's cost to this receipt's cost (default yes). */
    updateCost?: boolean
  },
  tx?: Tx,
) {
  const run = async (t: Tx) => {
    const loc = await ownLocationTx(t, ctx, input.locationId)
    if (loc.status !== "active") throw invalid({ locationId: "That location is archived" })
    for (const i of input.items)
      if (!Number.isInteger(i.quantityMilli) || i.quantityMilli <= 0)
        throw invalid({ quantity: "Quantities must be more than zero" })
    // Lock in a fixed order so concurrent receipts can't deadlock.
    const items = [...input.items].sort((a, b) => a.productId.localeCompare(b.productId))
    const ids = [...new Set(items.map((i) => i.productId))]
    if (!ids.length) return []
    const products = await lockStockProducts(t, ctx.orgId, ids)
    const byId = new Map(products.map((p) => [p.id, p]))
    const movements = []
    for (const i of items) {
      const p = byId.get(i.productId)
      if (!p) throw notFound()
      const current = await lockLevel(t, ctx.orgId, i.productId, loc.id)
      movements.push(
        await apply(
          t,
          ctx,
          {
            productId: i.productId,
            locationId: loc.id,
            kind: "receive",
            delta: i.quantityMilli,
            reference: input.reference,
            note: input.note,
            unitCostCents: i.unitCostCents,
          },
          current,
          p.unit,
        ),
      )
      if (input.updateCost !== false && p.currency === i.currency)
        await t
          .update(product)
          .set({ costCents: i.unitCostCents })
          .where(and(eq(product.id, i.productId), eq(product.orgId, ctx.orgId)))
    }
    return movements
  }
  return tx ? run(tx) : db.transaction(run)
}

export async function restockMany(
  ctx: InventoryContext,
  input: {
    locationId: string
    items: { productId: string; quantityMilli: number }[]
    reference?: string | null
    note?: string | null
  },
  tx?: Tx,
) {
  const run = async (t: Tx) => {
    const loc = await ownLocationTx(t, ctx, input.locationId)
    const want = new Map<string, number>()
    for (const i of input.items) {
      if (!Number.isInteger(i.quantityMilli) || i.quantityMilli <= 0)
        throw invalid({ quantity: "Quantities must be more than zero" })
      want.set(i.productId, (want.get(i.productId) ?? 0) + i.quantityMilli)
    }
    const ids = [...want.keys()].sort()
    if (!ids.length) return []
    const products = await lockStockProducts(t, ctx.orgId, ids)
    const unit = new Map(products.map((p) => [p.id, p.unit]))
    const movements = []
    for (const id of ids) {
      const current = await lockLevel(t, ctx.orgId, id, loc.id)
      movements.push(
        await apply(
          t,
          ctx,
          {
            productId: id,
            locationId: loc.id,
            kind: "receive",
            delta: want.get(id) ?? 0,
            reason: "customer_return",
            reference: input.reference,
            note: input.note,
          },
          current,
          unit.get(id) ?? "",
        ),
      )
    }
    return movements
  }
  return tx ? run(tx) : db.transaction(run)
}

/** Fast path only: the event survives even if the caller exits before this runs. */
export async function sendLowStockAlerts(ctx: InventoryContext, low: LowCandidate[]) {
  if (!low.length) return
  try {
    const eventIds = low.flatMap((l) => (l.eventId ? [l.eventId] : []))
    if (eventIds.length) {
      registerStockAlerts()
      await dispatchPending({
        orgId: ctx.orgId,
        eventIds,
        subscriberNames: [ALERT, REORDER],
        limit: eventIds.length,
      })
    }
    // Counts above the point close existing tasks; further issues can reconcile them too.
    await syncReorderTasks(
      ctx,
      low.filter((l) => !l.eventId).map((l) => l.productId),
    )
  } catch (error) {
    console.error("Post-commit stock follow-up failed", error)
  }
}

async function ownLocationTx(t: Tx, ctx: ScopedOrg, id: string) {
  const [row] = isUuid(id)
    ? await t
        .select()
        .from(location)
        .where(and(eq(location.id, id), eq(location.orgId, ctx.orgId)))
    : []
  if (!row) throw invalid({ locationId: "Choose a location from the list" })
  return row
}

// ---------- Reports ----------

function movementWhere(ctx: ScopedOrg, f: MovementFilter) {
  const filter = movementFilterSchema.parse(f)
  const where: SQL[] = [
    eq(stockMovement.orgId, ctx.orgId),
    siteFilter(ctx, "inventory.read", stockMovement.locationId),
  ]
  if (filter.q) {
    const term = likeTerm(filter.q)
    const match = or(
      ilike(product.name, term),
      ilike(product.sku, term),
      ilike(stockMovement.reference, term),
    )
    if (match) where.push(match)
  }
  if (filter.product) where.push(eq(stockMovement.productId, filter.product))
  if (filter.location) where.push(eq(stockMovement.locationId, filter.location))
  if (filter.kind) where.push(eq(stockMovement.kind, filter.kind))
  if (filter.from) where.push(gte(stockMovement.createdAt, new Date(`${filter.from}T00:00:00Z`)))
  if (filter.to) {
    const end = new Date(`${filter.to}T00:00:00Z`)
    end.setUTCDate(end.getUTCDate() + 1)
    where.push(lt(stockMovement.createdAt, end))
  }
  return { where: and(...where), filter }
}

const movementColumns = {
  id: stockMovement.id,
  createdAt: stockMovement.createdAt,
  kind: stockMovement.kind,
  quantityMilli: stockMovement.quantityMilli,
  balanceAfterMilli: stockMovement.balanceAfterMilli,
  reason: stockMovement.reason,
  reference: stockMovement.reference,
  note: stockMovement.note,
  productId: stockMovement.productId,
  sku: product.sku,
  productName: product.name,
  unit: product.unit,
  locationName: location.name,
  byName: user.name,
}

export async function listMovements(ctx: ScopedOrg, f: MovementFilter = {}) {
  const { where, filter } = movementWhere(ctx, f)
  const [rows, [total]] = await Promise.all([
    db
      .select(movementColumns)
      .from(stockMovement)
      .innerJoin(product, eq(product.id, stockMovement.productId))
      .innerJoin(location, eq(location.id, stockMovement.locationId))
      .leftJoin(user, eq(user.id, stockMovement.createdBy))
      .where(where)
      .orderBy(
        ...tableOrder(
          filter.sort,
          {
            when: stockMovement.createdAt,
            product: product.name,
            location: location.name,
            kind: stockMovement.kind,
            change: stockMovement.quantityMilli,
            after: stockMovement.balanceAfterMilli,
          },
          desc(stockMovement.createdAt),
          desc(stockMovement.id),
        ),
      )
      .limit(PAGE_SIZE)
      .offset((filter.page - 1) * PAGE_SIZE),
    db
      .select({ n: count() })
      .from(stockMovement)
      .innerJoin(product, eq(product.id, stockMovement.productId))
      .where(where),
  ])
  return { rows, total: total?.n ?? 0, page: filter.page, pageSize: PAGE_SIZE, filter }
}

const csvCell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v)
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  return `"${safe.replace(/"/g, '""')}"`
}

/** The ledger as CSV (formula-safe). Up to 10,000 rows. */
export async function movementsCsv(ctx: ScopedOrg, f: MovementFilter = {}) {
  const { where } = movementWhere(ctx, f)
  const rows = await db
    .select(movementColumns)
    .from(stockMovement)
    .innerJoin(product, eq(product.id, stockMovement.productId))
    .innerJoin(location, eq(location.id, stockMovement.locationId))
    .leftJoin(user, eq(user.id, stockMovement.createdBy))
    .where(where)
    .orderBy(desc(stockMovement.createdAt))
    .limit(10_000)
  const head = [
    "date",
    "sku",
    "product",
    "location",
    "type",
    "quantity",
    "balance_after",
    "unit",
    "reason",
    "reference",
    "note",
    "by",
  ]
  return [
    head.map(csvCell).join(","),
    ...rows.map((r) =>
      [
        r.createdAt.toISOString(),
        r.sku,
        r.productName,
        r.locationName,
        KIND_LABELS[r.kind],
        r.quantityMilli / 1000,
        r.balanceAfterMilli / 1000,
        r.unit,
        r.reason,
        r.reference,
        r.note,
        r.byName,
      ]
        .map((c) => csvCell(c as string | number | null))
        .join(","),
    ),
  ].join("\n")
}

/** Headline numbers: active products, stock value at cost (per currency), low and out counts. */
export async function inventorySummary(ctx: ScopedOrg) {
  const { onHand } = levelsFor(ctx)
  const [value, counts] = await Promise.all([
    db
      .select({
        currency: product.currency,
        cents:
          sql<number>`coalesce(sum(round(${stockLevel.quantityMilli}::numeric * ${product.costCents} / 1000)), 0)::bigint`.mapWith(
            Number,
          ),
      })
      .from(stockLevel)
      .innerJoin(product, eq(product.id, stockLevel.productId))
      .where(
        and(
          eq(stockLevel.orgId, ctx.orgId),
          eq(product.status, "active"),
          siteFilter(ctx, "inventory.read", stockLevel.locationId),
        ),
      )
      .groupBy(product.currency),
    db
      .select({
        products: count(),
        out: sql<number>`count(*) filter (where coalesce(${onHand.qty}, 0) <= 0)::int`,
        low: sql<number>`count(*) filter (where ${product.reorderPointMilli} > 0 and coalesce(${onHand.qty}, 0) > 0 and coalesce(${onHand.qty}, 0) <= ${product.reorderPointMilli})::int`,
      })
      .from(product)
      .leftJoin(onHand, eq(onHand.productId, product.id))
      .where(and(eq(product.orgId, ctx.orgId), eq(product.status, "active"))),
  ])
  return {
    value: value.filter((v) => v.cents > 0),
    ...(counts[0] ?? { products: 0, out: 0, low: 0 }),
  }
}

/** Active products at or below their reorder point, for a purchase list. */
export async function reorderList(ctx: ScopedOrg) {
  const { onHand, onHandQty } = levelsFor(ctx)
  return db
    .select({
      id: product.id,
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      onHandMilli: onHandQty,
      reorderPointMilli: product.reorderPointMilli,
      reorderQtyMilli: product.reorderQtyMilli,
    })
    .from(product)
    .leftJoin(onHand, eq(onHand.productId, product.id))
    .where(
      and(
        eq(product.orgId, ctx.orgId),
        eq(product.status, "active"),
        sql`${product.reorderPointMilli} > 0`,
        sql`coalesce(${onHand.qty}, 0) <= ${product.reorderPointMilli}`,
      ),
    )
    .orderBy(asc(product.name))
    .limit(1000)
}
