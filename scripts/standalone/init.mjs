import { readFileSync } from "node:fs"
import postgres from "postgres"

if (!process.env.DATABASE_URL)
  throw new Error("Set DATABASE_URL to a new, empty PostgreSQL database.")
const sql = postgres(process.env.DATABASE_URL, { max: 1 })
try {
  await sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL search_path = public")
    const [existing] =
      await tx`select 1 from pg_class where relnamespace='public'::regnamespace limit 1`
    if (existing) throw new Error("The public schema is not empty. No changes made.")
    const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8")
    await tx.unsafe(schema).simple()
  })
  console.log("Created the module schema.")
} finally {
  await sql.end()
}
