import { sql } from "drizzle-orm"
import { check, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"
import { organization } from "./auth"

// A missing row is normal operation. The database owns timestamps and revisions.
export const businessMaintenance = pgTable(
  "business_maintenance",
  {
    orgId: uuid("org_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    changedBy: uuid("changed_by").notNull(),
    revision: uuid("revision").defaultRandom().notNull(),
    minutes: integer("minutes").notNull(),
    reason: text("reason").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull(),
    until: timestamp("until", { withTimezone: true }),
  },
  (t) => [
    check(
      "maintenance_window",
      sql`${t.minutes} in (0,15,30,60,120) and ((${t.minutes}=0 and ${t.until} is null and ${t.reason}='') or (${t.minutes}>0 and ${t.until} is not null and length(trim(${t.reason})) between 1 and 160))`,
    ),
  ],
)

// Scheduler-level heartbeat only. Never store tenant data, totals or provider errors here.
export const schedulerStep = pgTable("scheduler_step", {
  step: text("step").primaryKey(),
  runId: uuid("run_id").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status", { enum: ["running", "finished", "failed"] }).notNull(),
})
