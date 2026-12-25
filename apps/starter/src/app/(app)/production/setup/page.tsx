import { shopSetup } from "@templates/production"
import { PageHeader } from "@templates/ui/card"
import { redirect } from "next/navigation"
import { ProductionSetup } from "@/components/shop-floor"
import { deskAccess } from "@/lib/desk-access"

export const metadata = { title: "Production setup" }
export default async function SetupPage() {
  const desk = await deskAccess()
  if (!desk.allowed.includes("/production/setup")) redirect("/dashboard")
  const setup = await shopSetup(desk)
  return (
    <>
      <PageHeader
        title="Production setup"
        description="Choose how new work orders run. Existing drafts and released orders keep their settings."
      />
      <ProductionSetup key={desk.orgId} org={desk.orgId} setup={setup} />
    </>
  )
}
