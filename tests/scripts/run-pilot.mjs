import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { cpSync } from "node:fs"
import { join } from "node:path"
import postgres from "postgres"

// Use a brand-new random database, never the configured database itself.
export async function runPilot(dir, pilot) {
  const url = new URL(process.env.TEST_DATABASE_URL)
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    !url.pathname.endsWith("_test")
  )
    throw new Error("Use a disposable local TEST_DATABASE_URL ending in _test")
  const name = "pilot_" + randomUUID().replaceAll("-", "") + "_test"
  url.pathname = "/postgres"
  const admin = postgres(url.href, { max: 1 })
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`)
    try {
      url.pathname = "/" + name
      const env = { PATH: process.env.PATH, DATABASE_URL: url.href, NODE_ENV: "test" }
      execFileSync(process.execPath, ["init.mjs"], { cwd: dir, env, stdio: "inherit" })
      const replay = spawnSync(process.execPath, ["init.mjs"], { cwd: dir, env, encoding: "utf8" })
      assert.match(replay.stderr, /public schema is not empty/)
      const sql = postgres(url.href, { max: 1 })
      try {
        const tables = await sql`select tablename from pg_tables where schemaname = 'public'`
        const forbidden = [
          "customer",
          "task",
          "employee",
          "invoice",
          "membership",
          "purchase_order",
          ...(pilot === "pos"
            ? ["location", "stock_level", "stock_movement", "product"]
            : pilot === "inventory"
              ? ["pos_register", "pos_sale"]
              : []),
        ]
        for (const { tablename } of tables)
          if (forbidden.includes(tablename)) throw new Error(`Unexpected table: ${tablename}`)
      } finally {
        await sql.end()
      }
      const cwd = dir
      for (const file of ["fixture.mjs", `verify-${pilot}.mjs`])
        cpSync(new URL(file, import.meta.url), join(cwd, file))
      execFileSync(
        process.execPath,
        [
          "--conditions=react-server",
          "--import",
          "tsx",
          "--import",
          "./services.mjs",
          `verify-${pilot}.mjs`,
        ],
        {
          cwd,
          stdio: "inherit",
          timeout: 60000,
          env,
        },
      )
    } finally {
      await admin.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`)
    }
  } finally {
    await admin.end()
  }
}
