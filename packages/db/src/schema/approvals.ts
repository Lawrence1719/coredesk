import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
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
import { hrDepartment } from "./hr"

const orgId = () =>
  uuid("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" })

/** Documents that can need approval. Modules add theirs here. */
export const APPROVAL_DOC_TYPES = [
  "purchase_requisition",
  "purchase_order",
  "supplier_bill",
  "expense",
  "discount",
  "pos_refund",
  "stock_variance",
  "production_time",
  "production_release",
] as const
export const APPROVER_TYPES = ["role", "user", "manager", "department_head"] as const
export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const

/**
 * When a document needs approval, and by whom. One rule with one step is a
 * simple threshold; several steps are levels (department head, then finance,
 * then the owner). The most specific matching rule wins.
 */
export const approvalRule = pgTable(
  "approval_rule",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    docType: text("doc_type", { enum: APPROVAL_DOC_TYPES }).notNull(),
    name: text("name").notNull(),
    /** Applies from this amount up (inclusive). Null means any amount. */
    minAmountCents: bigint("min_amount_cents", { mode: "number" }),
    currency: text("currency"),
    /** Only for requests from this department. Null means any. */
    departmentId: uuid("department_id"),
    /** Only for this category (e.g. "equipment"). Null means any. */
    category: text("category"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("approval_rule_org_idx").on(t.orgId, t.docType, t.active),
    unique("approval_rule_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "approval_rule_department_fk",
      columns: [t.departmentId, t.orgId],
      foreignColumns: [hrDepartment.id, hrDepartment.orgId],
    }).onDelete("cascade"),
  ],
)

export const approvalRuleStep = pgTable(
  "approval_rule_step",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    ruleId: uuid("rule_id").notNull(),
    position: integer("position").notNull(),
    approverType: text("approver_type", { enum: APPROVER_TYPES }).notNull(),
    /** For "role": owner or admin. */
    approverRole: text("approver_role"),
    /** For "user". */
    approverUserId: uuid("approver_user_id").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("approval_rule_step_position_uq").on(t.ruleId, t.position),
    foreignKey({
      name: "approval_rule_step_rule_fk",
      columns: [t.ruleId, t.orgId],
      foreignColumns: [approvalRule.id, approvalRule.orgId],
    }).onDelete("cascade"),
  ],
)

/** One document waiting for (or done with) approval. */
export const approvalRequest = pgTable(
  "approval_request",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    docType: text("doc_type", { enum: APPROVAL_DOC_TYPES }).notNull(),
    docId: uuid("doc_id").notNull(),
    title: text("title").notNull(),
    /** Where to open the document. */
    link: text("link").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    departmentId: uuid("department_id"),
    category: text("category"),
    requesterId: uuid("requester_id").references(() => user.id, { onDelete: "set null" }),
    ruleId: uuid("rule_id"),
    retailPayload: jsonb("retail_payload").$type<Record<string, unknown>>(),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    /** The rule's steps, copied when submitted, so editing a rule doesn't change requests in flight. */
    steps: jsonb("steps").$type<ApprovalStepSnapshot[]>().notNull(),
    currentStep: integer("current_step").notNull().default(0),
    status: text("status", { enum: APPROVAL_STATUSES }).notNull().default("pending"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("approval_request_org_idx").on(t.orgId, t.status, t.createdAt.desc()),
    // Stock counts use the separate per-location index in migration 0040.
    uniqueIndex("approval_request_open_uq")
      .on(t.orgId, t.docType, t.docId)
      .where(sql`${t.status} = 'pending' and ${t.docType} <> 'stock_variance'`),
    unique("approval_request_id_org_uq").on(t.id, t.orgId),
  ],
)

/** Every decision on a request. Append-only. */
export const approvalDecision = pgTable(
  "approval_decision",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    requestId: uuid("request_id").notNull(),
    step: integer("step").notNull(),
    deciderId: uuid("decider_id").references(() => user.id, { onDelete: "set null" }),
    approved: boolean("approved").notNull(),
    note: text("note"),
    decidedAt: timestamp("decided_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // One decision per step: two approvers clicking at once can't both decide it.
    uniqueIndex("approval_decision_step_uq").on(t.requestId, t.step),
    foreignKey({
      name: "approval_decision_request_fk",
      columns: [t.requestId, t.orgId],
      foreignColumns: [approvalRequest.id, approvalRequest.orgId],
    }).onDelete("cascade"),
  ],
)

/** A rule step as copied onto a request. */
export type ApprovalStepSnapshot = {
  approverType: ApproverType
  approverRole: string | null
  approverUserId: string | null
}

export type ApprovalRule = typeof approvalRule.$inferSelect
export type ApprovalRequest = typeof approvalRequest.$inferSelect
export type ApprovalDocType = (typeof APPROVAL_DOC_TYPES)[number]
export type ApproverType = (typeof APPROVER_TYPES)[number]
