import { sql } from "drizzle-orm"
import { bigint, foreignKey, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { customer } from "./crm"

export const MONEY_SOURCES = ["pos", "invoice", "booking", "membership"] as const

/**
 * Money in, from every module, in one append-only ledger. A sale at the till,
 * an invoice payment, a finished booking and a club renewal paid at the desk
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
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    index("money_entry_org_time_idx").on(t.orgId, t.occurredAt.desc()),
    index("money_entry_customer_idx").on(t.customerId),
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
