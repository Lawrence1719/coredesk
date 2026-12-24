import { sql } from "drizzle-orm"
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core"
import { organization } from "./auth"
import { catalogItem } from "./catalog"
import { customer } from "./crm"
import { product } from "./inventory"

// Only an explicit custom-field read should expose these internal values. Keep
// them off the parent row used by shared links, checkout, search and invoices.
export const customFieldSet = pgTable(
  "custom_field_set",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    target: text("target").notNull(),
    revision: integer("revision").notNull().default(1),
    fields: jsonb("fields").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.target] }),
    check("field_set_target", sql`${t.target} in ('customer','product','catalog_item')`),
    check(
      "field_set_shape",
      sql`${t.revision}>0 and jsonb_typeof(${t.fields})='array' and jsonb_array_length(${t.fields})<=50 and octet_length(${t.fields}::text)<=262144`,
    ),
  ],
)

function fieldValues(name: string, parent: typeof customer | typeof product | typeof catalogItem) {
  return pgTable(
    name,
    {
      orgId: uuid("org_id").notNull(),
      recordId: uuid("record_id").notNull(),
      revision: integer("revision").notNull().default(1),
      contents: jsonb("contents").$type<Record<string, string>>().notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.orgId, t.recordId] }),
      foreignKey({
        columns: [t.recordId, t.orgId],
        foreignColumns: [parent.id, parent.orgId],
        name: name + "_parent",
      }).onDelete("cascade"),
      check(
        name + "_shape",
        sql`${t.revision}>0 and jsonb_typeof(${t.contents})='object' and octet_length(${t.contents}::text)<=131072`,
      ),
    ],
  )
}
export const customerFields = fieldValues("customer_fields", customer)
export const productFields = fieldValues("product_fields", product)
export const catalogItemFields = fieldValues("catalog_item_fields", catalogItem)
