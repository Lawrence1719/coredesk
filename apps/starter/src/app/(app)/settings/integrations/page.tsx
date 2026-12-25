import { requireOrg } from "@templates/auth/guards"
import { notFound } from "next/navigation"
import { Integrations } from "@/components/integrations"
import { aiPanel } from "@/lib/ai/settings"
import { IntegrationError, settings } from "@/lib/integrations/registry"

export const metadata = { title: "Integrations" }
export default async function IntegrationsPage() {
  const ctx = await requireOrg()
  const data = await settings(ctx).catch((e) => {
    if (e instanceof IntegrationError) notFound()
    throw e
  })
  return <Integrations key={ctx.orgId} data={data} ai={await aiPanel(ctx)} />
}
