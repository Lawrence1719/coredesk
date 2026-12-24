import { sql } from "drizzle-orm"
import { bigint, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core"
import { organization } from "./auth"

/** Non-stock goods and services. A tracked product keeps its original stock
 * identity; historic receipts never infer stock handling from today's catalog. */
export const catalogItem = pgTable(
  "catalog_item",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["good", "service"] }).notNull(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    unit: text("unit").notNull(),
    category: text("category"),
    barcode: text("barcode"),
    description: text("description"),
    currency: text("currency").notNull(),
    priceCents: bigint("price_cents", { mode: "number" }).notNull(),
    trackingStartedAt: timestamp("tracking_started_at", { withTimezone: true }),
    status: text("status", { enum: ["active", "archived", "tracked"] })
      .notNull()
      .default("active"),
  },
  (t) => [
    unique("catalog_item_id_org_uq").on(t.id, t.orgId),
    uniqueIndex("catalog_item_sku_uq").on(t.orgId, sql`lower(${t.sku})`),
    uniqueIndex("catalog_item_barcode_uq").on(t.orgId, sql`lower(${t.barcode})`),
  ],
)
