import { requirePermission } from "@templates/auth/guards"
import { InventoryError } from "@templates/inventory"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { ProductForm } from "@/components/inventory"
import { productEditForm } from "@/lib/creation-forms"

export const metadata: Metadata = { title: "Edit product" }

export default async function EditProductPage({ params }: PageProps<"/inventory/[id]/edit">) {
  const { id } = await params
  const ctx = await requirePermission({ inventory: ["manage"] }).catch(() =>
    redirect(`/inventory/${id}`),
  )
  const props = await productEditForm(ctx, id).catch((e) => {
    if (e instanceof InventoryError) notFound()
    throw e
  })
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <PageHeader title={`Edit ${props.initial.name}`} />
      <Card>
        <ProductForm {...props} />
      </Card>
    </div>
  )
}
