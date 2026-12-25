import { shopAccess } from "@templates/production"
import "server-only"
import { demoEmail } from "@templates/auth"
import { requireOrg } from "@templates/auth/guards"
import { isModuleKey } from "@templates/core/modules"
import { isOrgOwner } from "@templates/features"
import { allowedHrefs } from "@templates/shell/server"
import { cache } from "react"
import { nav } from "@/config/nav"
import { currentFeatures } from "./features"

// Share one projection per server request, never across users or organizations.
export const deskAccess = cache(async () => {
  const { orgId, user } = await requireOrg()
  const features = await currentFeatures()
  const [hrefs, owner] = await Promise.all([
    allowedHrefs(nav, (f) => isModuleKey(f) && features.modules[f]),
    isOrgOwner({ orgId, user }),
  ])
  const floor = hrefs.includes("/production/job-cards")
    ? await shopAccess({ orgId, user })
    : undefined
  const allowed = hrefs.filter(
    (h) =>
      (h !== "/production/job-cards" || floor?.visible) &&
      (!["/production/schedule", "/production/machines"].includes(h) || floor?.showEquipment) &&
      (h !== "/production/quality" || floor?.showQuality) &&
      (h !== "/production/materials" || floor?.showMaterials) &&
      (user.email !== demoEmail || !["/settings/profile", "/settings/organization"].includes(h)) &&
      (!["/settings/setup", "/settings/integrations", "/settings/maintenance"].includes(h) ||
        owner) &&
      (h !== "/settings/custom-fields" ||
        features.modules.crm ||
        features.modules.inventory ||
        features.modules.pos) &&
      (h !== "/settings/access" || (owner && (features.modules.pos || features.modules.inventory))),
  )
  return { orgId, user, features, allowed, floor, owner }
})
