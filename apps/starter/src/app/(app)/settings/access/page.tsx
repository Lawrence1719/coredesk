import { requireOrg } from "@templates/auth/guards"
import { PageHeader } from "@templates/ui/card"
import { notFound } from "next/navigation"
import { SiteAccess } from "@/components/site-access"
import { AccessError, accessSettings } from "@/lib/retail-access"

export const metadata = { title: "Site access" }
export default async function AccessPage() {
  const ctx = await requireOrg()
  const data = await accessSettings(ctx).catch((e) => {
    if (e instanceof AccessError) notFound()
    throw e
  })
  if (!data.pos && !data.inventory) notFound()
  return (
    <div className="mx-auto grid w-full max-w-3xl min-w-0 gap-6">
      <PageHeader
        title="Site access"
        description="Decide where each person can work and who can request, review or complete a transaction."
      />
      <SiteAccess key={ctx.orgId} data={data} />
    </div>
  )
}
