// Always own the entire PostgreSQL instance. No configured database is reset or restored.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"

const cwd = fileURLToPath(new URL("../", import.meta.url))
const migrations = join(cwd, "../packages/db/drizzle")
const password = randomUUID()
const docker = (...args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    env: { ...process.env, POSTGRES_PASSWORD: password },
  }).trim()
const container = docker(
  "run",
  "--rm",
  "-d",
  "-p",
  "127.0.0.1::5432",
  "-e",
  "POSTGRES_PASSWORD",
  "postgres:17-alpine",
)
const inside = (...args) => docker("exec", container, ...args)

async function upgrade(client) {
  const dir = mkdtempSync(join(tmpdir(), "coredesk-0047-"))
  try {
    const meta = "meta/_journal.json"
    const journal = JSON.parse(readFileSync(join(migrations, meta), "utf8"))
    journal.entries = journal.entries.filter((e) => e.idx <= 47)
    assert.equal(journal.entries.at(-1).tag, "0047_service_collections")
    mkdirSync(join(dir, "meta"))
    writeFileSync(join(dir, meta), JSON.stringify(journal))
    for (const { tag } of journal.entries)
      copyFileSync(join(migrations, tag + ".sql"), join(dir, tag + ".sql"))
    const db = drizzle(client)
    await migrate(db, { migrationsFolder: dir })
    await client.unsafe(readFileSync(join(cwd, "sql/production-legacy.sql"), "utf8"))
    await migrate(db, { migrationsFolder: migrations })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function compare(source, restored) {
  const tables = (sql) =>
    sql`select schemaname,tablename from pg_tables where schemaname in ('public','drizzle') order by 1,2`
  const names = await tables(source)
  assert.equal(JSON.stringify(names), JSON.stringify(await tables(restored)))
  const required = new Set([
    "business_event",
    "business_event_delivery",
    "audit_log",
    "work_order_completion",
    "production_quality_event",
    "stock_movement",
    "__drizzle_migrations",
  ])
  let count = 0
  for (const { schemaname, tablename } of names) {
    const rows = (sql) =>
      sql`select to_jsonb(t)::text as row from ${sql(schemaname)}.${sql(tablename)} t order by 1`
    const [before, after] = await Promise.all([rows(source), rows(restored)])
    if (JSON.stringify(before) !== JSON.stringify(after))
      throw new Error("Restore mismatch: " + tablename)
    if (before.length) required.delete(tablename)
    count += before.length
  }
  assert.equal(required.size, 0, "Missing fixture rows: " + [...required].join(", "))
  console.log(
    `Restore matched ${count} rows in ${names.length} tables including migration history.`,
  )
}

try {
  const port = docker("port", container, "5432/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1]
  assert.ok(port, "Expected a loopback-only port")
  const base = `postgres://postgres:${password}@127.0.0.1:${port}/`
  const connect = (name) => postgres(base + name, { max: 1, onnotice: () => {} })
  const verify = (name) =>
    execFileSync(
      process.execPath,
      ["--conditions=react-server", "--import", "tsx", "scripts/verify-production.mjs"],
      {
        cwd,
        stdio: "inherit",
        env: { PATH: process.env.PATH, NODE_ENV: "test", DATABASE_URL: base + name },
      },
    )
  for (let n = 0; ; n++) {
    try {
      inside("pg_isready", "-h", "127.0.0.1", "-U", "postgres")
      break
    } catch (e) {
      if (n >= 100) throw e
      await delay(200)
    }
  }
  inside("createdb", "-U", "postgres", "legacy_test")
  const legacy = connect("legacy_test")
  try {
    await upgrade(legacy)
  } finally {
    await legacy.end()
  }
  verify("legacy_test")
  execFileSync("pnpm", ["exec", "vitest", "run", "integration/production-pilot.test.ts"], {
    cwd,
    stdio: "inherit",
    env: {
      ...process.env,
      TEST_DATABASE_URL: base + "pilot_test",
      DATABASE_URL: base + "pilot_test",
    },
  })
  inside("pg_dump", "-U", "postgres", "-Fc", "-f", "/tmp/pilot.dump", "pilot_test")
  inside("createdb", "-U", "postgres", "restored_test")
  inside(
    "pg_restore",
    "--exit-on-error",
    "--single-transaction",
    "-U",
    "postgres",
    "-d",
    "restored_test",
    "/tmp/pilot.dump",
  )
  const source = connect("pilot_test"),
    restored = connect("restored_test")
  try {
    await compare(source, restored)
  } finally {
    await Promise.all([source.end(), restored.end()])
  }
  verify("restored_test")
} finally {
  docker("rm", "-f", "-v", container)
}
