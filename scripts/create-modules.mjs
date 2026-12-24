import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { MODULES, planPreset } from "../packages/core/src/modules.ts"
import { pilotSchema } from "../packages/db/pilot-schema.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"))
const usage = "Usage: pnpm modules:create <inventory|pos|shop> <new-directory>"
const [preset, destination, ...extra] = process.argv.slice(2)
if (!["inventory", "pos", "shop"].includes(preset) || !destination || extra.length) {
  console.error(usage)
  process.exit(1)
}
const plan = planPreset(preset)
const dir = resolve(destination)
const packages = new Map()
function include(name) {
  if (!name.startsWith("@templates/") || packages.has(name)) return
  const path = join("packages", name.slice("@templates/".length))
  const pkg = read(join(path, "package.json"))
  if (pkg.name !== name) throw new Error("Wrong package: " + name)
  packages.set(name, { path, pkg })
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) include(dep)
}
for (const name of plan.packages) include(name)
const schema = pilotSchema(preset)
const modules = MODULES.filter((k) => plan.modules[k])
const { packageManager, engines } = read("package.json")
const { devDependencies: tests } = read("tests/package.json")
if (existsSync(dir))
  throw new Error("Choose a new directory. Existing destinations are never overwritten.")
mkdirSync(dir)
const copy = (file, to = file) => cpSync(join(root, file), join(dir, to), { recursive: true })
const write = (file, data) => writeFileSync(join(dir, file), JSON.stringify(data, null, 2) + "\n")
for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "LICENSE"]) copy(file)
for (const [name, { path, pkg }] of packages) {
  for (const part of ["tsconfig.json", "tsconfig", "src"]) {
    const file = join(path, part)
    if (existsSync(join(root, file))) copy(file)
  }
  if (name === "@templates/db") {
    delete pkg.exports["./pilot-schema"]
    pkg.scripts = { typecheck: "tsc" }
  }
  write(join(path, "package.json"), pkg)
}
const dependencies = Object.fromEntries(
  [...packages.keys()].filter((k) => k !== "@templates/config").map((k) => [k, "workspace:*"]),
)
write("package.json", {
  name: "retail-" + preset,
  private: true,
  type: "module",
  packageManager,
  engines,
  scripts: {
    "db:init": "node init.mjs",
    typecheck: "pnpm -r run typecheck",
    start: "node --conditions=react-server --import tsx services.mjs",
  },
  dependencies: {
    ...dependencies,
    postgres: tests.postgres,
    tsx: tests.tsx,
    "server-only": packages.get("@templates/features").pkg.dependencies["server-only"],
  },
})
write("installation.json", { preset, modules, packages: [...packages.keys()] })
writeFileSync(join(dir, "schema.sql"), schema.join("\n") + "\n")
for (const file of ["init.mjs", "services.mjs", "README.md"])
  copy("scripts/standalone/" + file, file)
if (preset === "shop") copy("apps/starter/src/lib/stock-connector.ts", "stock-connector.ts")
console.log("Created", dir, "with", modules.join(" + "), ". See README.md for setup.")
