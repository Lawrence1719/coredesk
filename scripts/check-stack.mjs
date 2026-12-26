// Use pnpm's workspace discovery and configuration parser, not a second list of packages.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const cwd = fileURLToPath(new URL("../", import.meta.url))
const pnpm = (...args) =>
  JSON.parse(execFileSync("pnpm", [...args, "--json"], { cwd, encoding: "utf8" }))
const catalog = pnpm("config", "get", "catalog")
const projects = pnpm("-r", "list", "--depth", "-1")
const used = new Set()
const problems = []

for (const { name, path } of projects) {
  const manifest = JSON.parse(readFileSync(join(path, "package.json"), "utf8"))
  if (name !== "coredesk" && !name.startsWith("@coredesk/")) {
    problems.push(name + " must use the @coredesk/ workspace scope")
  }
  // Peer ranges describe supported host versions; they aren't installation pins.
  for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [key, spec] of Object.entries(manifest[section] ?? {})) {
      const where = name + " → " + key
      if (key.startsWith("@coredesk/")) {
        if (!spec.startsWith("workspace:")) problems.push(where + " must use workspace:")
        continue
      }
      used.add(key)
      if (spec !== "catalog:") problems.push(where + " must use catalog:")
      if (!Object.hasOwn(catalog, key)) problems.push(where + " is missing from the catalog")
    }
  }
}

for (const [key, version] of Object.entries(catalog)) {
  if (!used.has(key)) problems.push(key + " is unused")
  if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(key + " needs an exact stable version")
}
for (const [a, b] of [
  ["react", "react-dom"],
  ["tailwindcss", "@tailwindcss/postcss"],
]) {
  if (catalog[a] !== catalog[b]) problems.push(a + " and " + b + " must move together")
}

if (problems.length) {
  console.error(problems.join("\n"))
  process.exitCode = 1
} else {
  console.log(
    "Checked",
    used.size,
    "catalog versions across",
    projects.length,
    "workspace projects.",
  )
}
