import { sql } from "drizzle-orm"
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"

/**
 * The business event outbox. A module writes an event in the same
 * transaction as the change it describes ("sale.completed", "deal.won"), so
 * an event exists if and only if the change committed. Subscribers in other
 * modules react to it afterwards. Append-only.
 */
export const businessEvent = pgTable(
  "business_event",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    /** The record it's about, for the event log and lookups. */
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    actorId: uuid("actor_id").references(() => user.id, { onDelete: "set null" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("business_event_org_idx").on(t.orgId, t.occurredAt.desc()),
    index("business_event_type_idx").on(t.type, t.occurredAt),
    index("business_event_ref_idx").on(t.refType, t.refId),
  ],
)

export const EVENT_DELIVERY_STATUSES = ["running", "done", "failed"] as const

/**
 * One row per (event, subscriber). A dispatcher claims the row ("running",
 * with a lease in `next_attempt_at`) before calling the subscriber, so two
 * dispatchers never run the same subscriber for the same event at once.
 * Failures keep the error and are retried with backoff; after the last
 * attempt `next_attempt_at` is cleared and the delivery stays "failed".
 */
export const businessEventDelivery = pgTable(
  "business_event_delivery",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => businessEvent.id, { onDelete: "cascade" }),
    subscriber: text("subscriber").notNull(),
    status: text("status", { enum: EVENT_DELIVERY_STATUSES }).notNull(),
    attempts: integer("attempts").notNull().default(1),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    handledAt: timestamp("handled_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.subscriber] }),
    index("business_event_delivery_retry_idx").on(t.status, t.nextAttemptAt),
  ],
)

export type BusinessEvent = typeof businessEvent.$inferSelect
