import { requirePermission } from "@templates/auth/guards"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { InvoiceEditor } from "@/components/invoicing"
import { invoiceForm } from "@/lib/creation-forms"
import { quickChoices } from "@/lib/quick-create"

export const metadata: Metadata = { title: "New invoice" }

export default async function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  const ctx = await requirePermission({ invoice: ["write"] }).catch(() => redirect("/invoices"))
  const sp = await searchParams
  const kind = sp.kind === "quote" ? "quote" : "invoice"
  const form = await invoiceForm(ctx, kind, sp.customer)
  const canSetUp = form.customers.length === 0 && (await quickChoices()).includes("customer")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title={`New ${kind}`} />
      {form.customers.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="No customers yet."
          description="You need a customer to prepare an invoice or quote."
          actions={
            canSetUp ? (
              <Link href="/customers/new" className="underline underline-offset-4">
                Add a customer
              </Link>
            ) : (
              <span className="text-muted-foreground">Ask a teammate to add a customer first.</span>
            )
          }
        />
      ) : (
        <Card>
          <InvoiceEditor {...form} />
        </Card>
      )}
    </div>
  )
}
