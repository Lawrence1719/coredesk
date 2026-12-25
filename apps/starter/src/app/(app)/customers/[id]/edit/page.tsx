import { requirePermission } from "@templates/auth/guards"
import { CrmError } from "@templates/crm"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { CustomerForm } from "@/components/crm"
import { customerEditForm } from "@/lib/creation-forms"

export const metadata: Metadata = { title: "Edit customer" }

export default async function EditCustomerPage({ params }: PageProps<"/customers/[id]/edit">) {
  const { id } = await params
  const ctx = await requirePermission({ customer: ["write"] }).catch(() =>
    redirect(`/customers/${id}`),
  )
  const props = await customerEditForm(ctx, id).catch((e) => {
    if (e instanceof CrmError) notFound()
    throw e
  })
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title={`Edit ${props.initial.name}`} />
      <Card className="min-w-0 p-4 sm:p-6">
        <CustomerForm {...props} />
      </Card>
    </div>
  )
}
