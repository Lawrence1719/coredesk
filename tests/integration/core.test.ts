import { readFileSync } from "node:fs"
import { PERMISSION_GROUPS } from "@templates/auth/catalog"
import {
  addDays,
  addMonths,
  computeTotals,
  daysBetween,
  isDay,
  isValidTimeZone,
  lineAmount,
  lineTax,
  parseMoney,
  parsePercent,
  parseQuantity,
  parseSignedMoney,
  parseStockQuantity,
  today,
} from "@templates/core"
import {
  integrationEnabled,
  isModuleKey,
  MODULE_CATALOG,
  MODULE_INTEGRATIONS,
  MODULE_PAGES,
  MODULES,
  POS_STOCK,
  planModules,
} from "@templates/core/modules"
import * as crm from "@templates/crm/definitions"
import { FEATURE_DEFAULTS, mergeFeatures } from "@templates/features/definitions"
import * as inventory from "@templates/inventory/definitions"
import * as invoicing from "@templates/invoicing/definitions"
import * as pos from "@templates/pos/definitions"
import { describe, expect, it } from "vitest"

describe("shared calculations", () => {
  it("keeps discounts out of nonnegative inputs and preserves the old price limits", () => {
    expect(crm.parseMoney).toBe(parseMoney)
    expect(crm.parseMoney("9,999,999,999,999.99")).toBe(999999999999999)
    expect(parseMoney("10000000000000")).toBeNull()
    expect(parseMoney("-1.50")).toBeNull()
    expect(parseSignedMoney("-1,250.5")).toBe(-125050)
    expect(pos.parseMoney("-1.50")).toBeNull()
    expect(pos.parseMoney("99999999999.99")).toBe(9999999999999)
    expect(pos.parseMoney("100000000000")).toBeNull()
    expect(parseMoney("2.001")).toBeNull()
    expect(parsePercent("12.05%")).toBe(1205)
    expect(parsePercent("100.01")).toBeNull()
  })

  it("keeps zero counts and large stock quantities distinct from sale lines", () => {
    expect(inventory.parseQuantity).toBe(parseStockQuantity)
    expect(invoicing.parseQuantity).toBe(parseQuantity)
    expect(pos.parseQuantity("0")).toBeNull()
    expect(inventory.parseQuantity("0")).toBeNull()
    expect(inventory.parseQuantity("0", { allowZero: true })).toBe(0)
    expect(parseQuantity("9,999,999.999")).toBe(9999999999)
    expect(parseQuantity("10000000")).toBeNull()
    expect(parseStockQuantity("999999999.999")).toBe(999999999999)
    expect(parseStockQuantity("1000000000")).toBeNull()
    expect(parseStockQuantity("1.0001")).toBeNull()
    expect(inventory.formatQuantity(1250, "kg")).toBe("1.25 kg")
  })

  it("rounds halves away from zero and computes tax per line, not on the subtotal", () => {
    expect(lineAmount(500, -1)).toBe(-1)
    expect(lineTax(5, 1000)).toBe(1)
    expect(lineTax(-5, 1000)).toBe(-1)
    const line = { quantityMilli: 1000, unitPriceCents: 5, taxRateBp: 1000 }
    expect(invoicing.computeTotals).toBe(computeTotals)
    expect(computeTotals([line, line])).toMatchObject({
      subtotalCents: 10,
      taxCents: 2,
      totalCents: 12,
    })
  })

  it("handles leap days and a local day different from UTC", () => {
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29")
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2)
    expect(isDay("2023-02-29")).toBe(false)
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29")
    expect(today("Asia/Manila", new Date("2024-02-29T17:00Z"))).toBe("2024-03-01")
    expect(isValidTimeZone("Asia/Manila")).toBe(true)
    expect(isValidTimeZone("Mars/Phobos")).toBe(false)
  })
})

function dependencies(pkg: string): string[] {
  const name = pkg.replace("@templates/", "")
  const url = new URL(`../../packages/${name}/package.json`, import.meta.url)
  return Object.keys(JSON.parse(readFileSync(url, "utf8")).dependencies ?? {})
}

describe("module registry", () => {
  it("distinguishes required packages from activated modules and pages", () => {
    const till = planModules(["pos", "pos"])
    expect(till.packages).toEqual(["@templates/pos"])
    expect(till.packages).toContain(POS_STOCK.owner)
    expect(MODULE_INTEGRATIONS["pos.stock"]).toEqual(["pos", "inventory"])
    expect(till.pages).toEqual([MODULE_PAGES.pos])
    expect(till.modules).toMatchObject({ pos: true, inventory: false, tasks: false, crm: false })
    expect(integrationEnabled(till.modules, "pos.stock")).toBe(false)
    const stock = planModules(["inventory"])
    expect(stock.pages).toEqual([MODULE_PAGES.inventory])
    expect(stock.packages).toEqual(["@templates/inventory"])
    const both = planModules(["inventory", "pos"])
    expect(both.packages).toEqual(["@templates/inventory", "@templates/pos"])
    expect(integrationEnabled(both.modules, "pos.stock")).toBe(true)
    expect(integrationEnabled(both.modules, "inventory.reorders")).toBe(false)
    expect(both.pages).toHaveLength(2)
  })

  it("shares one package without confusing project and task access", () => {
    const projects = planModules(["projects"])
    expect(projects.modules.tasks).toBe(false)
    expect(projects.pages).toEqual([MODULE_PAGES.projects])
    expect(planModules(["projects", "tasks"]).packages).toEqual(["@templates/tasks"])
  })

  it("accepts an empty selection but rejects unknown and inherited keys", () => {
    expect(planModules([])).toMatchObject({ packages: [], pages: [] })
    expect(Object.values(planModules([]).modules).every((flag) => !flag)).toBe(true)
    for (const bad of ["__proto__", "constructor", "toString", "typo"]) {
      expect(isModuleKey(bad)).toBe(false)
      expect(() => planModules(["pos", bad])).toThrow(/Unknown module/)
    }
  })

  it("retains the original defaults and explicit overrides on existing organizations", () => {
    expect(Object.values(FEATURE_DEFAULTS.modules).filter(Boolean)).toHaveLength(17)
    const org = mergeFeatures(FEATURE_DEFAULTS, { modules: { tasks: false, inventory: false } })
    expect(org.modules).toMatchObject({ tasks: false, inventory: false, pos: true, projects: true })
  })

  it("ties every registered page to an actual module permission", () => {
    const pages = planModules(MODULES).pages
    expect(new Set(pages.map((page) => page.href)).size).toBe(pages.length)
    expect(new Set(pages.map((page) => page.feature))).toEqual(new Set(MODULES))
    for (const page of pages) {
      const group = PERMISSION_GROUPS.find((g) => g.module === page.feature)
      for (const [resource, actions] of Object.entries(page.permission)) {
        for (const action of actions)
          expect(group?.items).toContainEqual(expect.objectContaining({ resource, action }))
      }
    }
  })

  it("requires all participating modules for each optional connection", () => {
    for (const name of Object.keys(MODULE_INTEGRATIONS) as (keyof typeof MODULE_INTEGRATIONS)[]) {
      const required = MODULE_INTEGRATIONS[name]
      const { modules } = planModules(required)
      expect(integrationEnabled(modules, name)).toBe(true)
      for (const key of required)
        expect(integrationEnabled({ ...modules, [key]: false }, name)).toBe(false)
    }
  })

  it("matches direct business package dependencies and keeps core dependency-free", () => {
    expect(dependencies("@templates/core")).toEqual([])
    const business = new Set<string>(MODULES.map((key) => MODULE_CATALOG[key].packageName))
    for (const entry of Object.values(MODULE_CATALOG)) {
      const actual = dependencies(entry.packageName).filter((pkg) => business.has(pkg))
      expect(actual.sort(), entry.packageName).toEqual(
        entry.requires.map((key) => MODULE_CATALOG[key].packageName).sort(),
      )
    }
  })
})
