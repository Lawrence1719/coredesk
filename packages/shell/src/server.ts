import "server-only"

import { can } from "@templates/auth/guards"

import type { NavGroup } from "./types"

/**
 * Returns the hrefs the current user may see. Pass the result to <AppShell allowed>.
 * (Icons can't cross the server→client boundary, so we send hrefs, not items.)
 * `featureOn` hides items whose module the business has switched off.
 */
export async function allowedHrefs(
  groups: NavGroup[],
  featureOn: (feature: string) => boolean = () => true,
): Promise<string[]> {
  const items = groups.flatMap((g) => g.items).filter((i) => !i.feature || featureOn(i.feature))
  const checks = await Promise.all(
    items.map(async (i) => (!i.permission || (await can(i.permission)) ? i : null)),
  )
  const granted = checks.filter((i) => i !== null)
  const pages = new Set(granted.filter((i) => !i.requiresAny).map((i) => i.href))
  return granted
    .filter((i) => !i.requiresAny || i.requiresAny.some((h) => pages.has(h)))
    .map((i) => i.href)
}
