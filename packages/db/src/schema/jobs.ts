import { sql } from "drizzle-orm"
import {
  bigint,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { customer } from "./crm"
import { location, product } from "./inventory"
import { invoice } from "./invoicing"

const orgId = () =>
  uuid("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" })

/** Per-org job numbering. Row-locked counter. */
export const jobSettings = pgTable("job_settings", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  prefix: text("prefix").notNull().default("JB-"),
  nextNumber: integer("next_number").notNull().default(1),
})

export const JOB_STATUSES = [
  "draft",
  "in_progress",
  "awaiting_signoff",
  "completed",
  "cancelled",
] as const
export const JOB_PRICING = ["fixed", "cost_plus"] as const

/**
 * A custom job for a customer: made or done to their specification (a gate,
 * a kitchen, a repair). Moves through the business's stages, collects the
 * materials and labour it really used, and is billed at the quoted price
 * or at cost plus a markup.
 */
export const job = pgTable(
  "job",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    customerId: uuid("customer_id").notNull(),
    title: text("title").notNull(),
    /** What the customer wants: sizes, finish, notes. */
    specs: text("specs"),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("draft"),
    /** The stages, copied from the business's settings when the job is made. */
    stages: jsonb("stages").$type<string[]>().notNull(),
    /** How many stages are done. */
    stagesDone: integer("stages_done").notNull().default(0),
    pricing: text("pricing", { enum: JOB_PRICING }).notNull().default("fixed"),
    quotedPriceCents: bigint("quoted_price_cents", { mode: "number" }).notNull().default(0),
    markupPercent: integer("markup_percent").notNull().default(0),
    currency: text("currency").notNull(),
    /** The estimate behind the price. */
    estMaterialsCents: bigint("est_materials_cents", { mode: "number" }).notNull().default(0),
    estLabourMinutes: integer("est_labour_minutes").notNull().default(0),
    estOtherCents: bigint("est_other_cents", { mode: "number" }).notNull().default(0),
    /** Per hour, for labour logged without its own rate. */
    labourRateCents: bigint("labour_rate_cents", { mode: "number" }).notNull().default(0),
    /** Actuals so far. */
    materialCostCents: bigint("material_cost_cents", { mode: "number" }).notNull().default(0),
    labourMinutes: integer("labour_minutes").notNull().default(0),
    labourCostCents: bigint("labour_cost_cents", { mode: "number" }).notNull().default(0),
    otherCostCents: bigint("other_cost_cents", { mode: "number" }).notNull().default(0),
    dueOn: date("due_on"),
    /** Where stocked materials are taken from. */
    locationId: uuid("location_id"),
    assignedTo: uuid("assigned_to").references(() => user.id, { onDelete: "set null" }),
    /** The quote it came from. */
    quoteId: uuid("quote_id"),
    depositPercent: integer("deposit_percent").notNull().default(0),
    depositInvoiceId: uuid("deposit_invoice_id"),
    finalInvoiceId: uuid("final_invoice_id"),
    signedOffBy: text("signed_off_by"),
    signedOffAt: timestamp("signed_off_at", { withTimezone: true }),
    signOffNote: text("sign_off_note"),
    cancelReason: text("cancel_reason"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    uniqueIndex("job_number_uq").on(t.orgId, t.number),
    index("job_org_idx").on(t.orgId, t.status, t.dueOn),
    index("job_customer_idx").on(t.orgId, t.customerId),
    // A quote becomes at most one live job.
    uniqueIndex("job_quote_uq")
      .on(t.quoteId)
      .where(sql`${t.quoteId} is not null and ${t.status} <> 'cancelled'`),
    unique("job_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "job_customer_fk",
      columns: [t.customerId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "job_location_fk",
      columns: [t.locationId, t.orgId],
      foreignColumns: [location.id, location.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "job_quote_fk",
      columns: [t.quoteId, t.orgId],
      foreignColumns: [invoice.id, invoice.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "job_deposit_invoice_fk",
      columns: [t.depositInvoiceId, t.orgId],
      foreignColumns: [invoice.id, invoice.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "job_final_invoice_fk",
      columns: [t.finalInvoiceId, t.orgId],
      foreignColumns: [invoice.id, invoice.orgId],
    }).onDelete("no action"),
  ],
)

export const JOB_COST_KINDS = ["material", "labour", "other"] as const

/** What a job really used: stocked materials, labour time, other costs. */
export const jobCost = pgTable(
  "job_cost",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    jobId: uuid("job_id").notNull(),
    kind: text("kind", { enum: JOB_COST_KINDS }).notNull(),
    description: text("description").notNull(),
    /** Materials from stock. */
    productId: uuid("product_id"),
    quantityMilli: bigint("quantity_milli", { mode: "number" }),
    /** Labour. */
    minutes: integer("minutes"),
    workerId: uuid("worker_id").references(() => user.id, { onDelete: "set null" }),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull().default(0),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    incurredOn: date("incurred_on").notNull(),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("job_cost_job_idx").on(t.jobId, t.incurredOn),
    foreignKey({
      name: "job_cost_job_fk",
      columns: [t.jobId, t.orgId],
      foreignColumns: [job.id, job.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "job_cost_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
  ],
)

/** Each stage as it's finished, by whom. Append-only. */
export const jobStageLog = pgTable(
  "job_stage_log",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    jobId: uuid("job_id").notNull(),
    stageIndex: integer("stage_index").notNull(),
    stage: text("stage").notNull(),
    note: text("note"),
    doneBy: uuid("done_by").references(() => user.id, { onDelete: "set null" }),
    doneAt: timestamp("done_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("job_stage_log_uq").on(t.jobId, t.stageIndex),
    foreignKey({
      name: "job_stage_log_job_fk",
      columns: [t.jobId, t.orgId],
      foreignColumns: [job.id, job.orgId],
    }).onDelete("cascade"),
  ],
)

export type Job = typeof job.$inferSelect
export type JobCost = typeof jobCost.$inferSelect
export type JobStatus = (typeof JOB_STATUSES)[number]
