import { sql } from "drizzle-orm"
import {
  bigint,
  date,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { customer } from "./crm"
import { hrDepartment } from "./hr"

/** Money in. */
export const MONEY_IN_SOURCES = ["pos", "invoice", "booking", "membership"] as const
/** Money out (recorded as negative amounts). */
export const MONEY_OUT_SOURCES = ["purchase", "expense", "payroll"] as const
export const MONEY_SOURCES = [...MONEY_IN_SOURCES, ...MONEY_OUT_SOURCES] as const

/**
 * Money in and out, from every module, in one append-only ledger. A sale at the till,
 * an invoice payment, a booking receipt and a club renewal paid at the desk
 * each add a row in the same transaction as the record they come from.
 * Refunds and reversals are negative rows; nothing is ever edited.
 */
export const moneyEntry = pgTable(
  "money_entry",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    /** Signed: a refund is negative. */
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    source: text("source", { enum: MONEY_SOURCES }).notNull(),
    /** What it was for, e.g. "pos_sale", "invoice_payment". */
    refType: text("ref_type").notNull(),
    refId: uuid("ref_id").notNull(),
    customerId: uuid("customer_id"),
    memo: text("memo"),
    collectionMethod: text("collection_method", { enum: ["cash", "card", "other"] }),
    priorCents: bigint("prior_cents", { mode: "number" }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    index("money_entry_org_time_idx").on(t.orgId, t.occurredAt.desc()),
    index("money_entry_customer_idx").on(t.customerId),
    uniqueIndex("money_entry_collection_step")
      .on(t.orgId, t.source, t.refId, t.priorCents)
      .where(sql`${t.priorCents} is not null`),
    uniqueIndex("money_entry_payroll_currency")
      .on(t.orgId, t.refId, t.currency)
      .where(sql`${t.source}='payroll'`),
    index("money_entry_ref_idx").on(t.refType, t.refId),
    foreignKey({
      name: "money_entry_customer_fk",
      columns: [t.customerId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
  ],
)

export type MoneyEntry = typeof moneyEntry.$inferSelect
export type MoneySource = (typeof MONEY_SOURCES)[number]

export const EXPENSE_STATUSES = ["submitted", "approved", "rejected", "cancelled"] as const
export const EXPENSE_PAID_VIA = ["cash", "card", "bank", "other"] as const

/**
 * Money spent outside purchasing: rent, a taxi, a repair. Goes through
 * approvals when a rule says so; once approved it's posted to the money
 * ledger as money out.
 */
export const expense = pgTable(
  "expense",
  {
    businessRef: text("business_ref"),
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    spentOn: date("spent_on").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull(),
    paidVia: text("paid_via", { enum: EXPENSE_PAID_VIA }).notNull(),
    departmentId: uuid("department_id"),
    status: text("status", { enum: EXPENSE_STATUSES }).notNull().default("submitted"),
    submittedBy: uuid("submitted_by").references(() => user.id, { onDelete: "set null" }),
    /** When it went into the money ledger. */
    postedAt: timestamp("posted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("expense_business_ref_uq").on(t.orgId, t.businessRef),
    index("expense_org_idx").on(t.orgId, t.spentOn.desc()),
    index("expense_status_idx").on(t.orgId, t.status),
    unique("expense_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "expense_department_fk",
      columns: [t.departmentId, t.orgId],
      foreignColumns: [hrDepartment.id, hrDepartment.orgId],
    }).onDelete("no action"),
  ],
)

export type Expense = typeof expense.$inferSelect
