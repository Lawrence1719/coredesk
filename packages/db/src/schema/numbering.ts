import { bigint, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core"
import { organization } from "./auth"

const business = () =>
  uuid("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" })

export const referenceCounter = pgTable(
  "reference_counter",
  {
    orgId: business(),
    series: text("series").notNull(),
    lastValue: bigint("last_value", { mode: "bigint" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.series] })],
)

// Both retailers search the same namespace. Null ownership quarantines legacy conflicts.
export const itemClaim = pgTable(
  "item_claim",
  {
    orgId: business(),
    code: text("code").notNull(),
    itemId: uuid("item_id"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.code] })],
)

export const creationReceipt = pgTable(
  "creation_receipt",
  {
    orgId: business(),
    actorId: uuid("actor_id").notNull(),
    requestId: uuid("request_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    result: jsonb("result").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.actorId, t.requestId] })],
)
