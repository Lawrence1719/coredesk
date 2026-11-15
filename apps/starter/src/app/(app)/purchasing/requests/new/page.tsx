import { requirePermission } from "@templates/auth/guards"
import { purchasingOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { RequestEditor } from "@/components/purchasing"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Ask for something" }

export default async function NewRequestPage() {
  const { orgId } = await requirePermission({ purchase: ["request"] }).catch(() =>
    redirect("/purchasing"),
  )
  const [o, f] = await Promise.all([purchasingOptions(orgId), currentFeatures()])
  return (
    <>
      <PageHeader
        title="Ask for something"
        description="List what's needed. It goes for approval if a rule says so, then someone orders it."
      />
      <Card>
        <RequestEditor
          id={null}
          products={o.products}
          suppliers={o.suppliers}
          departments={o.departments}
          prices={o.prices}
          initial={{
            title: "",
            reason: "",
            departmentId: "",
            neededBy: "",
            currency: f.business.currency,
            lines: [],
          }}
        />
      </Card>
    </>
  )
}
