import { jsonb, pgTable, timestamp, uuid } from "drizzle-orm/pg-core"

import { organization, user } from "./auth"

/**
 * Which modules and options a business uses. Stored as one JSON document per
 * organization and merged over defaults in code (`@templates/features`), so
 * new options can be added without a migration.
 */
export const orgFeatures = pgTable("org_features", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  settings: jsonb("settings").notNull().default({}),
  updatedBy: uuid("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
})
