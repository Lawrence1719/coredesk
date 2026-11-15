import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { location, product } from "./inventory"
import { salesOrder } from "./orders"

const orgId = () =>
  uuid("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" })

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}

/** Per-org work order numbering. Row-locked counter. */
export const productionSettings = pgTable("production_settings", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  workOrderPrefix: text("work_order_prefix").notNull().default("WO-"),
  workOrderNext: integer("work_order_next").notNull().default(1),
})

/**
 * A recipe: what goes into a product and the work it takes, for one batch
 * of `output_qty_milli`. Saving a change makes a new version; one version
 * per product is active.
 */
export const bom = pgTable(
  "bom",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    productId: uuid("product_id").notNull(),
    version: integer("version").notNull(),
    /** How much one batch makes, in thousandths of the product's unit. */
    outputQtyMilli: bigint("output_qty_milli", { mode: "number" }).notNull(),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("bom_version_uq").on(t.productId, t.version),
    uniqueIndex("bom_active_uq").on(t.productId).where(sql`${t.active}`),
    index("bom_org_idx").on(t.orgId),
    unique("bom_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "bom_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("cascade"),
  ],
)

export const bomComponent = pgTable(
  "bom_component",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    bomId: uuid("bom_id").notNull(),
    position: integer("position").notNull(),
    componentId: uuid("component_id").notNull(),
    /** Per batch, in thousandths of the component's unit. */
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    /** Extra lost in making it, in percent. */
    scrapPercent: integer("scrap_percent").notNull().default(0),
  },
  (t) => [
    uniqueIndex("bom_component_uq").on(t.bomId, t.componentId),
    foreignKey({
      name: "bom_component_bom_fk",
      columns: [t.bomId, t.orgId],
      foreignColumns: [bom.id, bom.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "bom_component_product_fk",
      columns: [t.componentId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
  ],
)

/** The work steps for one batch: how long, at what labour rate. */
export const bomOperation = pgTable(
  "bom_operation",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    bomId: uuid("bom_id").notNull(),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    minutes: integer("minutes").notNull(),
    /** Per hour. */
    labourRateCents: bigint("labour_rate_cents", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    index("bom_operation_bom_idx").on(t.bomId, t.position),
    foreignKey({
      name: "bom_operation_bom_fk",
      columns: [t.bomId, t.orgId],
      foreignColumns: [bom.id, bom.orgId],
    }).onDelete("cascade"),
  ],
)

export const WORK_ORDER_STATUSES = [
  "draft",
  "released",
  "in_progress",
  "completed",
  "cancelled",
] as const
export const WORK_ORDER_SOURCES = ["manual", "low_stock", "sales_order", "planning"] as const

/**
 * Making a quantity of a product. The recipe is copied in when it's made, so
 * later recipe changes don't change orders in flight. Costs build up as
 * materials are used and output is reported.
 */
export const workOrder = pgTable(
  "work_order",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    productId: uuid("product_id").notNull(),
    bomId: uuid("bom_id").notNull(),
    status: text("status", { enum: WORK_ORDER_STATUSES }).notNull().default("draft"),
    source: text("source", { enum: WORK_ORDER_SOURCES }).notNull().default("manual"),
    /** Made for this customer order (make to order). */
    salesOrderId: uuid("sales_order_id"),
    salesOrderLineId: uuid("sales_order_line_id"),
    /** Where materials come from and output goes. */
    locationId: uuid("location_id").notNull(),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    producedMilli: bigint("produced_milli", { mode: "number" }).notNull().default(0),
    scrapMilli: bigint("scrap_milli", { mode: "number" }).notNull().default(0),
    dueOn: date("due_on"),
    currency: text("currency").notNull(),
    /** Planned labour for the whole quantity, from the recipe. */
    standardMinutes: integer("standard_minutes").notNull().default(0),
    /** Average labour rate per hour, from the recipe. */
    labourRateCents: bigint("labour_rate_cents", { mode: "number" }).notNull().default(0),
    /** Actual costs so far. */
    materialCostCents: bigint("material_cost_cents", { mode: "number" }).notNull().default(0),
    absorbedMaterialCents: bigint("absorbed_material_cents", { mode: "number" })
      .notNull()
      .default(0),
    labourMinutes: integer("labour_minutes").notNull().default(0),
    labourCostCents: bigint("labour_cost_cents", { mode: "number" }).notNull().default(0),
    overheadCostCents: bigint("overhead_cost_cents", { mode: "number" }).notNull().default(0),
    notes: text("notes"),
    cancelReason: text("cancel_reason"),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("work_order_number_uq").on(t.orgId, t.number),
    index("work_order_org_idx").on(t.orgId, t.status, t.dueOn),
    index("work_order_product_idx").on(t.orgId, t.productId),
    // One live work order per customer order line.
    uniqueIndex("work_order_sales_line_uq")
      .on(t.salesOrderLineId)
      .where(sql`${t.salesOrderLineId} is not null and ${t.status} <> 'cancelled'`),
    unique("work_order_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "work_order_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "work_order_bom_fk",
      columns: [t.bomId, t.orgId],
      foreignColumns: [bom.id, bom.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "work_order_location_fk",
      columns: [t.locationId, t.orgId],
      foreignColumns: [location.id, location.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "work_order_sales_order_fk",
      columns: [t.salesOrderId, t.orgId],
      foreignColumns: [salesOrder.id, salesOrder.orgId],
    }).onDelete("no action"),
  ],
)

/** The materials a work order needs, copied from the recipe, and what's been used. */
export const workOrderMaterial = pgTable(
  "work_order_material",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    workOrderId: uuid("work_order_id").notNull(),
    componentId: uuid("component_id").notNull(),
    /** For the whole quantity, scrap included. */
    requiredMilli: bigint("required_milli", { mode: "number" }).notNull(),
    issuedMilli: bigint("issued_milli", { mode: "number" }).notNull().default(0),
    issuedCostCents: bigint("issued_cost_cents", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    uniqueIndex("work_order_material_uq").on(t.workOrderId, t.componentId),
    unique("work_order_material_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "work_order_material_wo_fk",
      columns: [t.workOrderId, t.orgId],
      foreignColumns: [workOrder.id, workOrder.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "work_order_material_product_fk",
      columns: [t.componentId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
  ],
)

/** Output reported against a work order, with what it cost. Append-only. */
export const workOrderCompletion = pgTable(
  "work_order_completion",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    workOrderId: uuid("work_order_id").notNull(),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    scrapMilli: bigint("scrap_milli", { mode: "number" }).notNull().default(0),
    labourMinutes: integer("labour_minutes").notNull().default(0),
    materialCostCents: bigint("material_cost_cents", { mode: "number" }).notNull(),
    labourCostCents: bigint("labour_cost_cents", { mode: "number" }).notNull(),
    overheadCostCents: bigint("overhead_cost_cents", { mode: "number" }).notNull(),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
    idempotencyKey: text("idempotency_key"),
    completedBy: uuid("completed_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("work_order_completion_wo_idx").on(t.workOrderId),
    uniqueIndex("work_order_completion_idem_uq")
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    foreignKey({
      name: "work_order_completion_wo_fk",
      columns: [t.workOrderId, t.orgId],
      foreignColumns: [workOrder.id, workOrder.orgId],
    }).onDelete("cascade"),
  ],
)

export type Bom = typeof bom.$inferSelect
export type WorkOrder = typeof workOrder.$inferSelect
export type WorkOrderMaterial = typeof workOrderMaterial.$inferSelect
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number]
