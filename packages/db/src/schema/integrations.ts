import { sql } from "drizzle-orm"
import {
  bigserial,
  check,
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
import { businessEvent } from "./events"

export const connectedApp = pgTable(
  "connected_app",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", {
      enum: ["api", "webhook", "email", "slack", "store", "calendar", "contacts", "stripe"],
    }).notNull(),
    scopes: text("scopes").array().notNull(),
    target: text("target"),
    keyHash: text("key_hash"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("connected_app_active_name")
      .on(t.orgId, sql`lower(${t.name})`)
      .where(sql`${t.revokedAt} is null`),
    uniqueIndex("connected_app_key").on(t.keyHash),
    check("connected_app_name", sql`length(trim(${t.name})) between 1 and 80`),
    check(
      "connected_app_scope",
      sql`cardinality(${t.scopes}) between 1 and 40 and array_position(${t.scopes},null) is null`,
    ),
    check(
      "connected_app_kind",
      sql`((${t.kind} in ('api','store') and ${t.keyHash} is not null and ${t.keyHash} ~ '^[0-9a-f]{64}$' and ${t.target} is null) or (${t.kind} in ('webhook','email','slack','calendar','contacts','stripe') and ${t.keyHash} is null and ${t.target} is not null)) and ((${t.kind}='store')=(${t.scopes}=array['orders.draft']))`,
    ),
  ],
)

export const integrationDelivery = pgTable(
  "integration_delivery",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    appId: uuid("app_id")
      .notNull()
      .references(() => connectedApp.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => businessEvent.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["pending", "running", "failed", "done"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAt: timestamp("next_at", { withTimezone: true }).defaultNow(),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    result: text("result"),
  },
  (t) => [
    unique("integration_delivery_once").on(t.appId, t.eventId),
    index("integration_delivery_cursor").on(t.appId, t.id),
    index("integration_delivery_due").on(t.nextAt).where(sql`${t.nextAt} is not null`),
    check(
      "integration_delivery_state",
      sql`${t.status} in ('pending','running','failed','done') and ${t.attempts}>=0`,
    ),
  ],
)

export const integrationOrder = pgTable(
  "integration_order",
  {
    appId: uuid("app_id")
      .notNull()
      .references(() => connectedApp.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    orderId: uuid("order_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("integration_order_once").on(t.appId, t.externalId),
    unique("integration_order_source").on(t.orderId),
  ],
)

// A persistent claim prevents double-publishing a record after a crash or timeout.
export const integrationExport = pgTable(
  "integration_export",
  {
    appId: uuid("app_id")
      .notNull()
      .references(() => connectedApp.id, { onDelete: "cascade" }),
    recordId: uuid("record_id").notNull(),
    state: text("state", { enum: ["pending", "sent", "uncertain"] })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("integration_export_once").on(t.appId, t.recordId),
    check("integration_export_state", sql`${t.state} in ('pending','sent','uncertain')`),
  ],
)
