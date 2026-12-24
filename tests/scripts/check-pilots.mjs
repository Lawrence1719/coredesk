// Fresh source-only workspaces. --workflows also provisions temporary PostgreSQL databases.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { planPreset } from "../../packages/core/src/modules.ts"
import { runPilot } from "./run-pilot.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))
const shared = [
  "config",
  "core",
  "catalog",
  "db",
  "events",
  "audit",
  "approvals",
  "notifications",
  "features",
]
const standalone = process.argv.includes("--standalone")
// Generated manifests differ from the root lockfile. A fresh CI runner can have
// all the packages from the frozen install but still lack resolution metadata.
const installMode = process.env.CI ? "--prefer-offline" : "--offline"

const workflows = process.argv.includes("--workflows")
for (const pilot of standalone || workflows ? ["inventory", "pos", "shop"] : ["inventory", "pos"]) {
  const dir = mkdtempSync(join(tmpdir(), "templates-pilot-"))
  const packages = planPreset(pilot).packages.map((name) => name.split("/")[1])
  console.log(`Checking ${pilot} with shared infrastructure and: ${packages.join(", ")}`)
  try {
    if (standalone || workflows) {
      const target = join(dir, "generated")
      const args = [
        "--experimental-strip-types",
        join(root, "scripts/create-modules.mjs"),
        pilot,
        target,
      ]
      execFileSync(process.execPath, args, { stdio: "inherit" })
      assert.equal(spawnSync(process.execPath, args).status, 1, "existing output must be rejected")
      for (const name of [
        "crm",
        "hr",
        "tasks",
        "purchasing",
        "invoicing",
        ...(pilot === "shop" ? [] : [pilot === "pos" ? "inventory" : "pos"]),
      ])
        assert.equal(
          existsSync(join(target, "packages", name)),
          false,
          "Unexpected package: " + name,
        )
      const run = (...args) => execFileSync("pnpm", args, { cwd: target, stdio: "inherit" })
      run("install", installMode, "--ignore-scripts", "--no-frozen-lockfile")
      run("typecheck")
      if (workflows) await runPilot(target, pilot)
      continue
    }
    for (const file of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
      cpSync(join(root, file), join(dir, file))
    }
    const infra = pilot === "pos" ? [...shared, "ledger"] : shared
    for (const name of [...infra, ...packages]) {
      for (const file of ["package.json", "tsconfig.json", "tsconfig", "src"]) {
        const path = join("packages", name, file)
        if (existsSync(join(root, path)))
          cpSync(join(root, path), join(dir, path), { recursive: true })
      }
    }
    const run = (...args) => execFileSync("pnpm", args, { cwd: dir, stdio: "inherit" })
    run("install", installMode, "--ignore-scripts", "--no-frozen-lockfile")
    run("--filter", `@templates/${pilot}...`, "typecheck")
  } catch (error) {
    console.error(`${pilot}: ${error.message}`, error.cause ?? "")
    process.exitCode = 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
