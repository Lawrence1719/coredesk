import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core"
import { organization } from "./auth"

export const aiSettings = pgTable(
  "ai_settings",
  {
    orgId: uuid("org_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    updatedBy: uuid("updated_by").notNull(),
    revision: uuid("revision").defaultRandom().notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    provider: text("provider").default("").notNull(),
    roles: text("roles").array().notNull().default([]),
    modules: text("modules").array().notNull().default([]),
    requestLimit: integer("request_limit").notNull().default(100),
    budgetCents: integer("budget_cents").notNull().default(500),
    schedule: text("schedule", { enum: ["off", "daily", "stock"] })
      .notNull()
      .default("off"),
  },
  (t) => [
    check(
      "ai_limits",
      sql`${t.requestLimit} between 1 and 100000 and ${t.budgetCents} between 1 and 1000000`,
    ),
    check(
      "ai_schedule",
      sql`${t.schedule} in ('off','daily','stock') and (${t.schedule}='off' or ${t.enabled}) and (${t.schedule}<>'stock' or ${t.modules} @> array['inventory'])`,
    ),
    check(
      "ai_grants",
      sql`not ${t.enabled} or (length(${t.provider})>0 and cardinality(${t.modules})>0 and ${t.roles} @> array['owner'] and not ${t.roles} @> array['demo-visitor'])`,
    ),
  ],
)
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").notNull(),
    revision: uuid("revision").notNull(),
    provider: text("provider").notNull(),
    modules: text("modules").array().notNull(),
    mode: text("mode", { enum: ["ask", "insights", "draft", "brief"] }).notNull(),
    cents: integer("cents").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    scheduledDay: date("scheduled_day"),
    status: text("status", { enum: ["pending", "done", "failed"] })
      .notNull()
      .default("pending"),
    tokens: integer("tokens"),
    brief: text("brief"),
  },
  (t) => [
    index("ai_month").on(t.orgId, t.at),
    unique("ai_one_brief").on(t.orgId, t.scheduledDay),
    check(
      "ai_attempt",
      sql`${t.cents}>0 and cardinality(${t.modules})>0 and ${t.mode} in ('ask','insights','draft','brief') and ${t.status} in ('pending','done','failed') and (${t.tokens} is null or ${t.tokens}>=0) and (${t.brief} is null or (${t.mode}='brief' and ${t.status}='done' and length(${t.brief})<=6000))`,
    ),
  ],
)
