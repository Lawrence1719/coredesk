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
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <PageHeader title={`Edit ${props.initial.name}`} />
      <Card>
        <CustomerForm {...props} />
      </Card>
    </div>
  )
}
