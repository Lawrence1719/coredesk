import "server-only"
import { audit } from "@templates/audit"
import { parseMoney, parseStockQuantity } from "@templates/core"
import { db } from "@templates/db"
import {
  catalogItem,
  location,
  orgFeatures,
  posShift,
  product,
  stockLevel,
  stockMovement,
} from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import { receiveMany } from "@templates/inventory"
import { type PosContext, PosError } from "@templates/pos"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import type { FieldInput } from "./custom-fields"
import { fieldWriter } from "./custom-record"

const inputSchema = z.object({
  itemId: z.uuid(),
  locationId: z.uuid(),
  counted: z.string(),
  cost: z.string(),
})
export type TrackingInput = z.input<typeof inputSchema>

/** Host bridge only: standalone POS never imports the stock service. */
export async function startTracking(ctx: PosContext, input: TrackingInput, custom?: FieldInput) {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) throw new PosError("Choose a good and a stock location.", 400)
  const { itemId, locationId, counted, cost } = parsed.data
  const quantityMilli = parseStockQuantity(counted, { allowZero: true })
  const costCents = parseMoney(cost)
  if (quantityMilli === null || costCents === null)
    throw new PosError("Enter a physical count and unit cost, including any zero values.", 400)
  const orgId = ctx.orgId
  const saved = await db
    .transaction(async (tx) => {
      // Exclusive against the shift-open and feature-switch guards, even on first setup.
      await tx.insert(orgFeatures).values({ orgId, settings: {} }).onConflictDoNothing()
      await tx.select().from(orgFeatures).where(eq(orgFeatures.orgId, orgId)).for("update")
      const { modules } = await getFeatures(orgId, tx)
      if (!modules.pos || !modules.inventory)
        throw new PosError("Enable POS and Inventory first.", 409)
      const [open] = await tx
        .select({ id: posShift.id })
        .from(posShift)
        .where(and(eq(posShift.orgId, orgId), eq(posShift.status, "open")))
        .limit(1)
      if (open) throw new PosError("Close all shifts before starting stock tracking.", 409)
      const [item] = await tx
        .select()
        .from(catalogItem)
        .where(and(eq(catalogItem.orgId, orgId), eq(catalogItem.id, itemId)))
        .for("update")
      if (!item || item.status !== "active" || item.kind !== "good")
        throw new PosError("Choose an active, untracked good.", 409)
      const [loc] = await tx
        .select()
        .from(location)
        .where(
          and(
            eq(location.orgId, orgId),
            eq(location.id, locationId),
            eq(location.status, "active"),
          ),
        )
        .for("share")
      if (!loc) throw new PosError("Choose an active stock location.", 409)
      if (item.barcode) {
        const [duplicate] = await tx
          .select({ id: product.id })
          .from(product)
          .where(
            and(eq(product.orgId, orgId), sql`lower(${product.barcode})=lower(${item.barcode})`),
          )
          .limit(1)
        if (duplicate) throw new PosError("A product already uses this barcode.", 409)
      }
      const { id, sku, name, unit, currency, category, description, barcode, priceCents } = item
      await tx.insert(product).values({
        id,
        orgId,
        sku,
        name,
        unit,
        currency,
        category,
        description,
        barcode,
        priceCents,
        costCents,
      })
      await fieldWriter(ctx, "product", custom)(tx, id)
      const reference = "Opening count"
      if (quantityMilli > 0) {
        await receiveMany(
          ctx,
          {
            locationId,
            items: [{ productId: id, quantityMilli, unitCostCents: costCents, currency }],
            reference,
            updateCost: false,
          },
          tx,
        )
      } else {
        // Preserve a verified zero as history without inventing a receipt.
        await tx.insert(stockLevel).values({ orgId, locationId, productId: id, quantityMilli })
        await tx.insert(stockMovement).values({
          orgId,
          locationId,
          productId: id,
          quantityMilli,
          kind: "count",
          balanceAfterMilli: 0,
          reference,
          createdBy: ctx.user.id,
        })
      }
      await tx
        .update(catalogItem)
        .set({ status: "tracked", trackingStartedAt: new Date() })
        .where(and(eq(catalogItem.orgId, orgId), eq(catalogItem.id, id)))
      return { id, sku }
    })
    .catch((e) => {
      if (e.cause?.code === "23505")
        throw new PosError("A stock product already uses that SKU or barcode.", 409)
      throw e
    })
  await audit(
    ctx,
    "catalog_item.tracked",
    "Started tracking " + saved.sku + " at " + locationId + " with " + counted + " on hand",
    { target: { type: "product", id: saved.id } },
  )
  return saved
}
