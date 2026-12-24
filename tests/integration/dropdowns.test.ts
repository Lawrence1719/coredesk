import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"
import { enabledIndex, filterOptions } from "../../packages/ui/src/select-options"

const options = ["All", "Sales (disabled)", "Sales", "Service", "Unavailable"].map((label, i) => ({
  label,
  value: String(i),
  disabled: i === 1 || i === 4,
}))

it("selects by visible index after search, skipping disabled matches", () => {
  const matches = filterOptions(options, "  SALES ")
  expect(matches.map((o) => o.value)).toEqual(["1", "2"])
  expect(enabledIndex(matches, 0, 1)).toBe(1)
  expect(enabledIndex(filterOptions(options, "disabled"), 0, 1)).toBe(-1)
  expect(enabledIndex(filterOptions(options, "none"), 0, 1)).toBe(-1)
})

it("skips disabled rows in both directions without landing past either end", () => {
  expect(enabledIndex(options, 1, 1)).toBe(2)
  expect(enabledIndex(options, 1, -1)).toBe(0)
  expect(enabledIndex(options, 4, -1)).toBe(3)
  expect(enabledIndex(options, 4, 1)).toBe(-1)
  expect(enabledIndex(options, -1, -1)).toBe(-1)
})

it("keeps dropdowns, calendars, confirmations and notifications in the shared UI package", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const bypasses: string[] = []
  for (const dir of ["apps", "packages"]) {
    for (const project of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (!project.isDirectory()) continue
      const src = join(dir, project.name, "src")
      if (!readdirSync(join(root, dir, project.name)).includes("src")) continue
      for (const file of readdirSync(join(root, src), { recursive: true, encoding: "utf8" })) {
        if (!/\.tsx?$/.test(file)) continue
        const source = readFileSync(join(root, src, file), "utf8")
        if (/\balert\s*\(/.test(source)) bypasses.push(join(src, file))
        if (src === "packages/ui/src") continue
        if (
          /\b(?:window|globalThis)\.(?:confirm|prompt)\s*\(|role="alertdialog"/.test(source) ||
          (/\b(?:confirm|prompt|confirmForm)\s*\(|<ConfirmButton\b/.test(source) &&
            !source.includes('from "@templates/ui/confirm"')) ||
          /<(select|datalist)\b|@radix-ui\/react-dropdown-menu|role="(listbox|menu)"/.test(
            source,
          ) ||
          /<input\b[^>]*\btype=["'](?:date|datetime-local)["']|\bdate:\s*["']date["']/.test(source)
        )
          bypasses.push(join(src, file))
      }
    }
  }
  expect(bypasses).toEqual([])
})
