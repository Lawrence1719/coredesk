import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "@typescript/typescript6"
import { expect, it } from "vitest"

const root = fileURLToPath(new URL("../../packages/", import.meta.url))

// The catalog describes business integrations. This checks the actual source of
// every package, including type imports, re-exports and literal dynamic imports.
it("keeps packages portable, acyclic and consistent with their dependency manifests", () => {
  const graph = new Map<string, Set<string>>()
  const errors: string[] = []
  for (const folder of readdirSync(root)) {
    const base = join(root, folder)
    if (!existsSync(join(base, "package.json"))) continue
    const manifest = JSON.parse(readFileSync(join(base, "package.json"), "utf8"))
    const name: string = manifest.name
    const declared = new Set(
      Object.keys(manifest.dependencies ?? {}).filter((key) => key.startsWith("@coredesk/")),
    )
    const used = new Set<string>()
    graph.set(name, used)
    const src = join(base, "src")
    if (!existsSync(src)) continue
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!/\.[cm]?[jt]sx?$/.test(file)) continue
      const path = join(src, file)
      const code = readFileSync(path, "utf8")
      for (const { fileName: spec } of ts.preProcessFile(code, true, true).importedFiles) {
        if (
          spec.startsWith("@/") ||
          spec.startsWith("/") ||
          (spec.startsWith(".") && !resolve(dirname(path), spec).startsWith(base + sep))
        ) {
          errors.push(`${name}/src/${file}: import crosses the package boundary: ${spec}`)
        }
        if (!spec.startsWith("@coredesk/")) continue
        const dep = spec.split("/").slice(0, 2).join("/")
        if (dep === name) continue
        used.add(dep)
        if (!declared.has(dep)) errors.push(`${name}/src/${file}: undeclared dependency ${dep}`)
      }
    }
    for (const dep of declared) if (!used.has(dep)) errors.push(`${name}: unused dependency ${dep}`)
  }

  const checked = new Set<string>()
  function visit(name: string, chain: string[]) {
    if (checked.has(name)) return
    if (chain.includes(name)) throw new Error("Package cycle: " + [...chain, name].join(" → "))
    const imports = graph.get(name)
    if (!imports) throw new Error(`Unknown workspace dependency ${name} from ${chain.at(-1)}`)
    for (const dep of imports) visit(dep, [...chain, name])
    checked.add(name)
  }
  for (const name of graph.keys()) visit(name, [])
  expect(errors).toEqual([])
})
