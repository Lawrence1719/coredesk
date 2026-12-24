import { requirePermission } from "@templates/auth/guards"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { ProductForm } from "@/components/inventory"

import { productForm } from "@/lib/creation-forms"

export const metadata: Metadata = { title: "New product" }

export default async function NewProductPage() {
  const ctx = await requirePermission({ inventory: ["manage"] }).catch(() => redirect("/inventory"))
  const form = await productForm(ctx)
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <PageHeader title="New product" />
      <Card>
        <ProductForm {...form} />
      </Card>
    </div>
  )
}
