import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { location, product, stockMovement } from "./inventory"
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
    businessRef: text("business_ref"),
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
    uniqueIndex("bom_business_ref_uq").on(t.orgId, t.businessRef),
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
    policyVersion: integer("policy_version"),
    routeId: uuid("route_id"),
    draftRevision: integer("draft_revision").notNull().default(1),
    status: text("status", { enum: WORK_ORDER_STATUSES }).notNull().default("draft"),
    source: text("source", { enum: WORK_ORDER_SOURCES }).notNull().default("manual"),
    /** Made for this customer order (make to order). */
    salesOrderId: uuid("sales_order_id"),
    salesOrderLineId: uuid("sales_order_line_id"),
    /** Where materials come from and output goes. */
    locationId: uuid("location_id").notNull(),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    heldMilli: bigint("held_milli", { mode: "number" }).notNull().default(0),
    shortReason: text("short_reason"),
    producedMilli: bigint("produced_milli", { mode: "number" }).notNull().default(0),
    scrapMilli: bigint("scrap_milli", { mode: "number" }).notNull().default(0),
    dueOn: date("due_on"),
    currency: text("currency").notNull(),
    /** Planned labour for the whole quantity, from the recipe. */
    estimateCents: bigint("estimate_cents", { mode: "number" }),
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
    foreignKey({
      columns: [t.orgId, t.policyVersion],
      foreignColumns: [productionPolicy.orgId, productionPolicy.version],
    }),
    foreignKey({
      columns: [t.routeId, t.orgId, t.bomId, t.locationId],
      foreignColumns: [
        productionRoute.id,
        productionRoute.orgId,
        productionRoute.bomId,
        productionRoute.locationId,
      ],
    }),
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
    effortVersion: integer("effort_version"),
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

// Shop floor versions are append-only. Execution checks live membership, not historical role labels.
export const productionPolicy = pgTable(
  "production_policy",
  {
    orgId: orgId(),
    version: integer().notNull(),
    preset: text({ enum: ["basic", "standard", "advanced"] }).notNull(),
    cards: boolean().notNull(),
    review: boolean().notNull(),
    standard: text("standard"),
    equipment: boolean().notNull().default(false),
    materials: boolean().notNull().default(false),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.orgId, t.version] })],
)

export const productionStation = pgTable(
  "production_station",
  {
    id: uuid().defaultRandom().primaryKey(),
    orgId: orgId(),
    locationId: uuid("location_id").notNull(),
    name: text().notNull(),
    createdBy: uuid("created_by").notNull(),
  },
  (t) => [
    unique().on(t.id, t.orgId, t.locationId),
    uniqueIndex("station_name").on(t.orgId, t.locationId, sql`lower(${t.name})`),
    foreignKey({ columns: [t.locationId, t.orgId], foreignColumns: [location.id, location.orgId] }),
  ],
)

export const productionRoute = pgTable(
  "production_route",
  {
    id: uuid().defaultRandom().primaryKey(),
    orgId: orgId(),
    bomId: uuid("bom_id").notNull(),
    locationId: uuid("location_id").notNull(),
    version: integer().notNull(),
    stations: uuid().array().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    unique().on(t.orgId, t.bomId, t.locationId, t.version),
    unique().on(t.id, t.orgId, t.bomId, t.locationId),
    foreignKey({ columns: [t.locationId, t.orgId], foreignColumns: [location.id, location.orgId] }),
    foreignKey({ columns: [t.bomId, t.orgId], foreignColumns: [bom.id, bom.orgId] }),
  ],
)

export const productionCard = pgTable(
  "production_card",
  {
    id: uuid().defaultRandom().primaryKey(),
    orgId: uuid("org_id").notNull(),
    workOrderId: uuid("work_order_id").notNull(),
    locationId: uuid("location_id").notNull(),
    stationId: uuid("station_id").notNull(),
    step: integer().notNull(),
    operation: text().notNull(),
    assignee: uuid(),
    revision: integer().notNull().default(0),
    done: bigint({ mode: "number" }).notNull().default(0),
  },
  (t) => [
    unique().on(t.id, t.orgId),
    unique().on(t.workOrderId, t.step),
    index("production_assigned").on(t.orgId, t.assignee),
    foreignKey({
      columns: [t.workOrderId, t.orgId],
      foreignColumns: [workOrder.id, workOrder.orgId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.stationId, t.orgId, t.locationId],
      foreignColumns: [productionStation.id, productionStation.orgId, productionStation.locationId],
    }),
  ],
)

export const productionTime = pgTable(
  "production_time",
  {
    id: uuid().defaultRandom().primaryKey(),
    orgId: uuid("org_id").notNull(),
    cardId: uuid("card_id").notNull(),
    operatorId: uuid("operator_id").notNull(),
    started: timestamp({ withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
    stopped: timestamp({ withTimezone: true }),
    quantity: bigint({ mode: "number" }).notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.cardId, t.orgId],
      foreignColumns: [productionCard.id, productionCard.orgId],
    }).onDelete("cascade"),
    uniqueIndex("one_active_operator").on(t.orgId, t.operatorId).where(sql`${t.stopped} is null`),
    uniqueIndex("one_active_timer").on(t.cardId).where(sql`${t.stopped} is null`),
    index("production_segments").on(t.cardId, t.started),
  ],
)

/** One immutable record per allocation. Use and return refer to the actual issue lot. */
export const materialEvent = pgTable(
  "production_material_event",
  {
    id: uuid().defaultRandom().primaryKey(),
    orgId: orgId(),
    materialId: uuid("material_id").notNull(),
    kind: text({ enum: ["reserve", "release", "issue", "use", "return"] }).notNull(),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    costCents: bigint("cost_cents", { mode: "number" }).notNull().default(0),
    issueId: uuid("issue_id"),
    movementId: uuid("movement_id").references(() => stockMovement.id),
    commandKey: uuid("command_key"),
    actorId: uuid("actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`clock_timestamp()`)
      .notNull(),
  },
  (t) => [
    foreignKey({
      name: "material_event_line_fk",
      columns: [t.materialId, t.orgId],
      foreignColumns: [workOrderMaterial.id, workOrderMaterial.orgId],
    }).onDelete("cascade"),
    foreignKey({ name: "material_event_issue_fk", columns: [t.issueId], foreignColumns: [t.id] }),
    uniqueIndex("material_event_command").on(t.orgId, t.commandKey),
    uniqueIndex("material_event_move").on(t.movementId),
    index("material_event_line").on(t.materialId, t.createdAt),
    index("material_event_source").on(t.issueId),
  ],
)

// One immutable node per quantity split. Only receive/dispose are terminal.
export const qualityEvent = pgTable(
  "production_quality_event",
  {
    id: uuid().defaultRandom().primaryKey(),
    orgId: orgId(),
    completionId: uuid("completion_id")
      .notNull()
      .references(() => workOrderCompletion.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id"),
    kind: text({
      enum: ["hold", "pass", "rework", "reject", "repair", "dispose", "receive"],
    }).notNull(),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    costCents: bigint("cost_cents", { mode: "number" }).notNull().default(0),
    extraCents: bigint("extra_cents", { mode: "number" }).notNull().default(0),
    minutes: integer().notNull().default(0),
    note: text(),
    actorId: uuid("actor_id").notNull(),
    commandKey: uuid("command_key"),
    revision: integer().notNull().default(0),
    movementId: uuid("movement_id").references(() => stockMovement.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [
    foreignKey({ columns: [t.sourceId], foreignColumns: [t.id], name: "quality_source_fk" }),
    uniqueIndex("quality_command").on(t.orgId, t.commandKey),
    uniqueIndex("quality_receipt").on(t.movementId),
    uniqueIndex("quality_report").on(t.completionId).where(sql`${t.sourceId} is null`),
    uniqueIndex("quality_split").on(t.sourceId, t.revision),
    index("quality_history").on(t.completionId, t.createdAt),
  ],
)

export const productionMachine = pgTable(
  "production_machine",
  {
    businessRef: text("business_ref"),
    id: uuid().primaryKey().defaultRandom(),
    orgId: orgId(),
    locationId: uuid("location_id").notNull(),
    stationId: uuid("station_id").notNull(),
    name: text().notNull(),
    setup: integer().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    uniqueIndex("production_machine_business_ref_uq").on(t.orgId, t.businessRef),
    unique().on(t.id, t.orgId),
    uniqueIndex("production_machine_name").on(t.locationId, sql`lower(${t.name})`),
    foreignKey({
      columns: [t.stationId, t.orgId, t.locationId],
      foreignColumns: [productionStation.id, productionStation.orgId, productionStation.locationId],
    }),
  ],
)

const machineRecord = () => ({
  id: uuid().primaryKey().defaultRandom(),
  orgId: orgId(),
  machineId: uuid("machine_id").notNull(),
  starts: timestamp({ withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamps.createdAt,
})
export const productionShift = pgTable(
  "production_shift",
  {
    ...machineRecord(),
    ends: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.machineId, t.orgId],
      foreignColumns: [productionMachine.id, productionMachine.orgId],
    }).onDelete("cascade"),
  ],
)

export const productionService = pgTable(
  "production_service",
  {
    ...machineRecord(),
    ends: timestamp({ withTimezone: true }),
    reason: text().notNull(),
    commandKey: uuid("command_key"),
    cleared: timestamp({ withTimezone: true }),
    clearedBy: uuid("cleared_by"),
    resolution: text(),
  },
  (t) => [
    foreignKey({
      columns: [t.machineId, t.orgId],
      foreignColumns: [productionMachine.id, productionMachine.orgId],
    }).onDelete("cascade"),
    unique().on(t.machineId, t.starts),
    unique().on(t.orgId, t.commandKey),
    uniqueIndex("production_one_breakdown")
      .on(t.machineId)
      .where(sql`${t.ends} is null and ${t.cleared} is null`),
  ],
)

export const productionSlot = pgTable(
  "production_slot",
  {
    ...machineRecord(),
    ends: timestamp({ withTimezone: true }).notNull(),
    cardId: uuid("card_id").notNull(),
    booking: uuid().notNull(),
    released: timestamp({ withTimezone: true }),
    reason: text(),
    serviceId: uuid("service_id").references(() => productionService.id),
  },
  (t) => [
    foreignKey({
      columns: [t.machineId, t.orgId],
      foreignColumns: [productionMachine.id, productionMachine.orgId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.cardId, t.orgId],
      foreignColumns: [productionCard.id, productionCard.orgId],
    }).onDelete("cascade"),
    index("production_booking").on(t.booking),
    index("production_card_slots").on(t.cardId, t.createdAt),
  ],
)
