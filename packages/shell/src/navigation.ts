import type { NavGroup, NavItem } from "./types"

export function visibleNavigation(nav: NavGroup[], allowed: string[]) {
  return nav
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => allowed.includes(item.href)),
    }))
    .filter((group) => group.items.length > 0)
}

// Build sections after access filtering so a hidden first page cannot orphan a heading.
export function pageSections(items: NavItem[]): NavGroup[] {
  const groups = new Map<string | undefined, NavItem[]>()
  for (const item of items) {
    const entries = groups.get(item.section) ?? []
    entries.push(item)
    groups.set(item.section, entries)
  }
  return Array.from(groups, ([label, items]) => ({ label, items }))
}

export function readFavorites(raw: string | null): string[] {
  try {
    const data: unknown = JSON.parse(raw ?? "[]")
    return Array.isArray(data)
      ? [...new Set(data.filter((id): id is string => typeof id === "string"))]
      : []
  } catch {
    return []
  }
}

export const defaultSidebars = { compactRail: true, compactPages: false, folded: false }

export function readSidebars(raw: string | null) {
  try {
    const data = JSON.parse(raw ?? "null")
    return {
      compactRail: data?.compactRail !== false,
      compactPages: data?.compactPages === true,
      folded: data?.folded === true,
    }
  } catch {
    return defaultSidebars
  }
}

// Stored names only affect the order of already authorized workspaces.
export function railLayout(nav: NavGroup[], favorites: string[]) {
  const start = nav.filter((g) => g.placement === "start")
  const end = nav.filter((g) => g.placement === "end")
  const middle = nav.filter((g) => !g.placement)
  const pinned = middle.filter((g) => g.rail && favorites.includes(g.rail))
  const clusters = new Map<string, NavGroup[]>()
  for (const group of middle) {
    if (pinned.includes(group)) continue
    const key = group.cluster ?? "Workspaces"
    const entries = clusters.get(key) ?? []
    entries.push(group)
    clusters.set(key, entries)
  }
  pinned.sort((a, b) => favorites.indexOf(a.rail ?? "") - favorites.indexOf(b.rail ?? ""))
  return { start, end, pinned, clusters }
}
