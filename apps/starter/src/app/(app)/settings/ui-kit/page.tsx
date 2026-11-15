import { requireOrg } from "@templates/auth/guards"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"

import { UiKit } from "@/components/ui-kit"

export const metadata: Metadata = { title: "UI kit" }

export default async function UiKitPage() {
  await requireOrg()
  return (
    <div className="grid gap-8">
      <PageHeader
        title="UI kit"
        description="The shared pieces every module uses: dialogs, toasts, dropdowns, date pickers and error messages. Try them here."
      />
      <UiKit />
    </div>
  )
}
