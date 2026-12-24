import { requirePermission } from "@templates/auth/guards"
import { purchasingOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { PurchaseOrderEditor } from "@/components/purchasing"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "New purchase order" }

export default async function NewPurchaseOrderPage({
  searchParams,
}: PageProps<"/purchasing/orders/new">) {
  const { orgId } = await requirePermission({ purchase: ["order"] }).catch(() =>
    redirect("/purchasing/orders"),
  )
  const [o, f] = await Promise.all([purchasingOptions(orgId), currentFeatures()])
  const sp = await searchParams
  const preset =
    typeof sp.supplier === "string" ? o.suppliers.find((s) => s.id === sp.supplier) : undefined
  if (f.purchasing.requireRequest)
    return (
      <Card className="text-sm">
        Purchase orders come from approved requests here.{" "}
        <Link href="/purchasing/requests/new" className="underline underline-offset-2">
          Start a request
        </Link>
        .
      </Card>
    )
  return (
    <>
      <PageHeader title="New purchase order" />
      {o.suppliers.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="No suppliers yet."
          description="Add a supplier before creating a purchase order."
          actions={
            <Link href="/purchasing/suppliers/new" className="underline underline-offset-4">
              Add a supplier
            </Link>
          }
        />
      ) : (
        <Card>
          <PurchaseOrderEditor
            id={null}
            products={o.products}
            suppliers={o.suppliers}
            locations={o.locations}
            prices={o.prices}
            initial={{
              supplierId: preset?.id ?? "",
              locationId: o.locations.length === 1 ? (o.locations[0]?.id ?? "") : "",
              orderDate: new Date().toISOString().slice(0, 10),
              expectedOn: "",
              currency: preset?.currency ?? f.business.currency,
              notes: "",
              lines: [],
            }}
          />
        </Card>
      )}
    </>
  )
}
