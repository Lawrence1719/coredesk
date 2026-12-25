import { requirePermission } from "@templates/auth/guards"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { CustomerForm } from "@/components/crm"

import { customerForm } from "@/lib/creation-forms"

export const metadata: Metadata = { title: "New customer" }

export default async function NewCustomerPage() {
  const ctx = await requirePermission({ customer: ["write"] }).catch(() => redirect("/customers"))
  const form = await customerForm(ctx)
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="New customer" />
      <Card className="min-w-0 p-4 sm:p-6">
        <CustomerForm {...form} />
      </Card>
    </div>
  )
}
