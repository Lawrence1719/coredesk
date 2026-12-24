import { sql } from "drizzle-orm"
import { check, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core"
import { member } from "./auth"

// A membership identifies both a person and a business. Rejoining creates
// a new membership, not a way to inherit a former member's preferences.
export const workspacePreference = pgTable(
  "workspace_preference",
  {
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    workspace: text("workspace").notNull(),
    layout: jsonb("layout").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.memberId, t.workspace] }),
    check("workspace_key", sql`${t.workspace} ~ '^[a-z][a-z0-9_-]{0,47}$'`),
    check(
      "workspace_layout_size",
      sql`jsonb_typeof(${t.layout})='object' and octet_length(${t.layout}::text)<=4096`,
    ),
  ],
)
