import { requireOrg } from "@templates/auth/guards"
import { FeaturesError } from "@templates/features"
import { PageHeader } from "@templates/ui/card"
import Link from "next/link"
import { notFound } from "next/navigation"
import { SetupWizard } from "@/components/setup-wizard"
import { businessSetup } from "@/lib/business-setup"

export const metadata = { title: "Business setup" }
export default async function SetupPage() {
  const ctx = await requireOrg()
  const data = await businessSetup(ctx).catch((error) => {
    if (error instanceof FeaturesError && error.status === 403) notFound()
    throw error
  })
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-6">
      <PageHeader
        title="Business setup"
        description="Set up the modules you chose. You can leave and resume at the first unfinished step."
        actions={
          <Link
            href="/settings/modules"
            className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            Change modules
          </Link>
        }
      />
      <SetupWizard key={data.orgId} data={data} />
    </div>
  )
}
