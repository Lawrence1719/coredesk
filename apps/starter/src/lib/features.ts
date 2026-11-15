import "server-only"

import { requireOrg } from "@templates/auth/guards"
import { getFeatures, type ModuleKey } from "@templates/features"
import { notFound } from "next/navigation"
import { cache } from "react"

/** The business's features, once per request. */
export const currentFeatures = cache(async () => {
  const { orgId } = await requireOrg()
  return getFeatures(orgId)
})

/** 404s a module's pages when the business has switched the module off. */
export async function requireModule(key: ModuleKey) {
  if (!(await currentFeatures()).modules[key]) notFound()
}
