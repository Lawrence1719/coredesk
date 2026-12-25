import { requirePermission } from "@templates/auth/guards"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { SupplierForm } from "@/components/purchasing"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Add supplier" }

export default async function NewSupplierPage() {
  await requirePermission({ purchase: ["order"] }).catch(() => redirect("/purchasing/suppliers"))
  const f = await currentFeatures()
  return (
    <>
      <PageHeader title="Add supplier" />
      <Card className="min-w-0 p-4 sm:p-6">
        <SupplierForm
          id={null}
          initial={{
            name: "",
            email: "",
            phone: "",
            address: "",
            paymentTermsDays: 30,
            leadTimeDays: 7,
            currency: f.business.currency,
            taxId: "",
            notes: "",
          }}
        />
      </Card>
    </>
  )
}
