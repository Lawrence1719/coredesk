import { expect, it } from "vitest"
import { nav } from "@/config/nav"
import {
  pageSections,
  railLayout,
  readFavorites,
  readSidebars,
  visibleNavigation,
} from "../../packages/shell/src/navigation"

it("keeps utility links fixed and moves favorites without duplicating workspaces", () => {
  const { start, pinned, clusters, end } = railLayout(
    nav,
    readFavorites('["Work","Desk","Settings","Contacts","Work","unknown"]'),
  )
  expect(start.map((g) => g.rail)).toEqual(["Desk", "Inbox"])
  expect(end.map((g) => g.rail)).toEqual(["Settings"])
  expect(pinned.map((g) => g.rail)).toEqual(["Work", "Contacts"])
  expect([...clusters.keys()]).toEqual(["Trading", "Operations"])
  const all = [...start, ...pinned, ...Array.from(clusters.values()).flat(), ...end]
  expect(all).toHaveLength(nav.length)
  expect(new Set(all)).toEqual(new Set(nav))
})

it("never grants access through stored favorites or displays empty sections", () => {
  const visible = visibleNavigation(nav, [
    "/dashboard",
    "/contacts",
    "/contacts/people",
    "/contacts/types",
  ])
  const { pinned, clusters, end } = railLayout(visible, ["Finance", "Contacts", "Settings"])
  expect(clusters.size).toBe(0)
  expect(end).toEqual([])
  expect(pinned.map((g) => g.rail)).toEqual(["Contacts"])
  const groups = pageSections(pinned[0]!.items)
  expect(groups.map((g) => g.label)).toEqual([undefined, "Directory", "Management"])
  expect(groups.flatMap((g) => g.items.map((i) => i.href))).toEqual([
    "/contacts",
    "/contacts/people",
    "/contacts/types",
  ])
  expect(visibleNavigation(nav, [])).toEqual([])
})

it("groups every permitted page once and keeps workspace landing pages first", () => {
  for (const workspace of nav) {
    const groups = pageSections(workspace.items)
    const links = groups.flatMap((g) => g.items)
    expect(links[0]).toBe(workspace.items[0])
    expect(new Set(links.map((i) => i.href)).size).toBe(workspace.items.length)
    expect(new Set(groups.map((g) => g.label)).size).toBe(groups.length)
    if (!workspace.placement) expect(groups.some((g) => g.label)).toBe(true)
  }
  const contacts = nav.find((g) => g.rail === "Contacts")!
  expect(pageSections(contacts.items).map((g) => g.label)).toEqual([
    undefined,
    "Directory",
    "Reports",
    "Management",
  ])
  const team = pageSections(nav.find((g) => g.rail === "HR")!.items).find((g) => g.label === "Team")
  expect(team?.items.map((i) => i.href)).toEqual(["/hr", "/hr/time", "/hr/leave", "/hr/payroll"])
})

it("ignores damaged or outdated browser storage", () => {
  expect(readFavorites(null)).toEqual([])
  expect(readFavorites("{")).toEqual([])
  expect(readFavorites("{}")).toEqual([])
  expect(readFavorites('[null,false,{},1,"HR","HR"]')).toEqual(["HR"])
})

it("remembers each sidebar width independently of page visibility", () => {
  const defaults = { compactRail: true, compactPages: false, folded: false }
  expect(readSidebars(null)).toEqual(defaults)
  expect(readSidebars("{")).toEqual(defaults)
  expect(readSidebars('{"compactRail":0,"folded":"yes"}')).toEqual(defaults)
  expect(readSidebars('{"compactPages":true}')).toEqual({ ...defaults, compactPages: true })
  const saved = { compactRail: false, compactPages: true, folded: true }
  expect(readSidebars(JSON.stringify(saved))).toEqual(saved)
})
