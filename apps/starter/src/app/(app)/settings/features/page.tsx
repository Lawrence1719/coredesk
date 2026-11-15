import { requirePermission } from "@templates/auth/guards"
import { CURRENCIES } from "@templates/crm/definitions"
import { getFeatures, MODULE_LABELS, MODULES } from "@templates/features"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { FeaturesForm } from "@/components/features"

export const metadata: Metadata = { title: "Features" }

export default async function FeaturesPage() {
  const { orgId } = await requirePermission({ organization: ["update"] }).catch(() =>
    redirect("/settings/organization"),
  )
  const features = await getFeatures(orgId)
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <PageHeader
        title="Features"
        description="Choose what this business uses and how. Switched-off modules leave the menu; their data stays."
      />
      <Card className="p-5">
        <FeaturesForm
          initial={features}
          modules={MODULES.map((key) => ({ key, ...MODULE_LABELS[key] }))}
          currencies={[...CURRENCIES]}
        />
      </Card>
    </div>
  )
}
