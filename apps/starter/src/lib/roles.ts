import "server-only"

import { PERMISSION_GROUPS } from "@coredesk/auth/catalog"
import { isModuleKey } from "@coredesk/core/modules"

import type { GroupView } from "@/components/roles"

import { currentFeatures } from "./features"

/** The permission catalog, with modules this business has switched off marked. */
export async function permissionGroups(): Promise<GroupView[]> {
  const { modules } = await currentFeatures()
  return PERMISSION_GROUPS.map((g) => ({
    ...g,
    off: g.module ? !isModuleKey(g.module) || !modules[g.module] : false,
  }))
}
