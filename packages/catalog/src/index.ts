import "server-only"

import { audit } from "@templates/audit"
import { db, type RecordExtension, type TableParams, tableWindow } from "@templates/db"
import { type CreationKey, createItemOnce } from "@templates/db/creation"
import { auditLog, catalogItem } from "@templates/db/schema"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import {
  type CatalogChange,
  catalogChangeSchema,
  type UntrackedInput,
  untrackedInputSchema,
} from "./definitions"

export * from "./definitions"

type Context = { orgId: string; user: { id: string; name: string; email: string } }
type Org = Pick<Context, "orgId">

/** Authenticate and check the host's catalog-management permission before calling. */
export async function createCatalogItem(
  ctx: Context,
  input: UntrackedInput,
  extend?: RecordExtension,
  key?: CreationKey,
) {
  const { price, ...fields } = untrackedInputSchema.parse(input)
  const { row, replayed } = await createItemOnce(
    ctx,
    key,
    ["catalogItem", input],
    async (conn) => {
      const [row] = await conn
        .insert(catalogItem)
        .values({ ...fields, orgId: ctx.orgId, priceCents: price })
        .returning()
      if (!row) throw new Error("Catalog item was not saved")
      return row
    },
    async (tx, id) =>
      (
        await tx
          .select()
          .from(catalogItem)
          .where(and(eq(catalogItem.orgId, ctx.orgId), eq(catalogItem.id, id)))
      )[0],
    extend,
  )
  if (!replayed)
    await audit(ctx, "catalog_item.created", `Added ${row.kind} ${row.sku} ${row.name}`, {
      target: { type: "catalog_item", id: row.id },
    })
  return row
}

export function listCatalogItems(ctx: Org, currency: string) {
  return db
    .select()
    .from(catalogItem)
    .where(
      and(
        eq(catalogItem.orgId, ctx.orgId),
        eq(catalogItem.status, "active"),
        eq(catalogItem.currency, currency),
      ),
    )
    .orderBy(asc(catalogItem.name))
    .limit(5000)
}

export async function catalogItemsById(ctx: Org, ids: string[]) {
  if (!ids.length) return []
  return db
    .select()
    .from(catalogItem)
    .where(and(eq(catalogItem.orgId, ctx.orgId), inArray(catalogItem.id, ids)))
}

// The PostgreSQL row version is opaque to the client and changes on every update,
// including when a non-stock good becomes an inventory product.
const version = sql<string>`xmin::text`
export async function catalogPage(
  ctx: Org,
  currency: string,
  filter: TableParams & { status?: string },
) {
  const t = catalogItem
  const page = tableWindow(
    filter,
    { name: t.name, sku: t.sku, price: t.priceCents, category: t.category },
    [t.name, t.sku, t.barcode, t.category],
  )
  const rows = await db
    .select({
      ...page.count,
      id: t.id,
      sku: t.sku,
      name: t.name,
      barcode: t.barcode,
      unit: t.unit,
      category: t.category,
      description: t.description,
      priceCents: t.priceCents,
      currency: t.currency,
      kind: t.kind,
      status: t.status,
      version,
    })
    .from(t)
    .where(
      and(
        eq(t.orgId, ctx.orgId),
        eq(t.currency, currency),
        filter.status === "active" || filter.status === "archived"
          ? eq(t.status, filter.status)
          : inArray(t.status, ["active", "archived"]),
        page.search,
      ),
    )
    .orderBy(...page.order(asc(t.name), asc(t.id)))
    .limit(page.limit)
    .offset(page.offset)
  return {
    rows,
    page: page.offset / page.limit + 1,
    pageSize: page.limit,
    total: rows[0]?.matching ?? 0,
  }
}

export class CatalogConflict extends Error {}

/** Hosts check POS management and the current till currency before writing. */
export async function changeCatalogItem(ctx: Context, input: CatalogChange) {
  const { id, version: expected, currency, change } = catalogChangeSchema.parse(input)
  const action = change.action
  return db.transaction(async (tx) => {
    // Serialize against module shutdown, including in a POS-only installation.
    const [settings] = await tx.execute<{ disabled: boolean }>(
      sql`select (locked_org_settings(${ctx.orgId}) #>> '{modules,pos}')='false' as disabled`,
    )
    if (settings?.disabled) throw new CatalogConflict("POS is disabled.")
    const [before] = await tx
      .select({ price: catalogItem.priceCents, sku: catalogItem.sku })
      .from(catalogItem)
      .where(
        and(
          eq(catalogItem.orgId, ctx.orgId),
          eq(catalogItem.id, id),
          eq(catalogItem.currency, currency),
          eq(catalogItem.status, action === "restore" ? "archived" : "active"),
          eq(version, expected),
        ),
      )
      .for("update")
    if (!before)
      throw new CatalogConflict(
        "This item changed or is no longer available. Refresh the catalog and try again.",
      )
    let patch: Partial<typeof catalogItem.$inferInsert>
    if (change.action === "edit") {
      const { price, ...fields } = change.fields
      patch = { ...fields, priceCents: price }
    } else patch = { status: action === "archive" ? "archived" : "active" }
    await tx
      .update(catalogItem)
      .set(patch)
      .where(and(eq(catalogItem.id, id), eq(catalogItem.orgId, ctx.orgId)))
    const verb = { edit: "updated", archive: "archived", restore: "restored" }[action]
    await tx.insert(auditLog).values({
      orgId: ctx.orgId,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      actorEmail: ctx.user.email,
      targetId: id,
      targetType: "catalog_item",
      action: "catalog_item." + verb,
      summary: `${before.sku} ${verb}${action === "restore" ? " to the till" : ""}`,
      metadata: {
        currency,
        previousPriceCents: before.price,
        priceCents: patch.priceCents ?? before.price,
      },
    })
  })
}
