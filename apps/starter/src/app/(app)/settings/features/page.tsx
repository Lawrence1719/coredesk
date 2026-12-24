import { requirePermission } from "@templates/auth/guards"
import { CURRENCIES } from "@templates/core"
import { getFeatures } from "@templates/features"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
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
        description="Set business defaults and policies for your active modules."
      />
      <Link
        className="text-sm font-medium text-primary underline underline-offset-4"
        href="/settings/modules"
      >
        Choose which modules this business uses
      </Link>
      <Card className="p-5">
        <FeaturesForm key={orgId} orgId={orgId} initial={features} currencies={[...CURRENCIES]} />
      </Card>
    </div>
  )
}
