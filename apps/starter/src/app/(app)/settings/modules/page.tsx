import { requirePermission } from "@templates/auth/guards"
import { getFeatures, installedModules, isOrgOwner } from "@templates/features"
import { PageHeader } from "@templates/ui/card"
import { redirect } from "next/navigation"
import { ModuleInstaller } from "@/components/module-installer"

export const metadata = { title: "Modules" }
export default async function ModulesPage() {
  const { orgId, user } = await requirePermission({ organization: ["update"] }).catch(() =>
    redirect("/settings/organization"),
  )
  const [{ modules }, owner] = await Promise.all([getFeatures(orgId), isOrgOwner({ orgId, user })])
  const before = installedModules.filter((k) => modules[k])
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-4xl gap-6">
      <PageHeader
        title="Modules"
        description="Choose what this business uses. Your team’s roles still determine what each person can do."
      />
      <ModuleInstaller
        owner={owner}
        key={orgId}
        orgId={orgId}
        available={installedModules}
        before={before}
      />
    </div>
  )
}
