// No fallback URL: this command is also used to check an explicitly selected hosted branch.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { readMigrationFiles } from "drizzle-orm/migrator"
import postgres from "postgres"

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for the database to verify")
const folder = new URL("./drizzle/", import.meta.url)
const { entries } = JSON.parse(readFileSync(new URL("meta/_journal.json", folder), "utf8"))
const expected = readMigrationFiles({ migrationsFolder: fileURLToPath(folder) })
const client = postgres(process.env.DATABASE_URL, { max: 1, prepare: false })
try {
  const rows = await client.begin("read only", async (tx) => {
    const [table] = await tx`select to_regclass('drizzle.__drizzle_migrations') as name`
    if (!table.name) return []
    return tx`select created_at, hash from drizzle.__drizzle_migrations order by id`
  })
  const changed = []
  for (const [i, row] of rows.entries()) {
    const file = expected[i]
    if (!file || file.folderMillis !== Number(row.created_at)) {
      throw new Error(
        `Unexpected migration sequence at row ${i + 1}. Check the target and release before migrating.`,
      )
    }
    if (file.hash !== row.hash) changed.push(entries[i].tag)
  }
  console.log(
    `Recorded ${rows.length}/${expected.length} migrations through ${entries[rows.length - 1]?.tag ?? "none"}.`,
  )
  if (changed.length) {
    console.error("SQL checksum mismatch. Investigate before migrating:", changed.join(", "))
    process.exitCode = 1
  } else {
    console.log("All recorded timestamps and SQL checksums match.")
  }
  if (rows.length < expected.length) {
    console.error(
      "Pending:",
      entries
        .slice(rows.length)
        .map((e) => e.tag)
        .join(", "),
    )
    process.exitCode = 1
  }
} finally {
  await client.end()
}
