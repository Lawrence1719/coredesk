import { sql } from "drizzle-orm"
import {
  date,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"
import { organization } from "./auth"

// Actor IDs deliberately survive account deletion. The transition guard checks
// current membership, and the audit log retains the display name at the time.
export const payrollRun = pgTable(
  "payroll_run",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    week: date("week").notNull(),
    status: text("status", { enum: ["submitted", "returned", "approved", "paid"] })
      .notNull()
      .default("submitted"),
    snapshot: jsonb("snapshot").notNull(),
    revision: text("revision").notNull(),
    submittedBy: uuid("submitted_by").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    returnReason: text("return_reason"),
    paidBy: uuid("paid_by"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    reference: text("reference"),
  },
  (t) => [
    uniqueIndex("payroll_active_week").on(t.orgId, t.week).where(sql`${t.status} <> 'returned'`),
    index("payroll_history").on(t.orgId, t.week, t.submittedAt),
  ],
)
export type PayrollRun = typeof payrollRun.$inferSelect
