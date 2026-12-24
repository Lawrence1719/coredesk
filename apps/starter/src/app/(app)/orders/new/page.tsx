import { requirePermission } from "@templates/auth/guards"
import { orderOptions, today } from "@templates/orders"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { OrderEditor } from "@/components/orders"
import { currentFeatures } from "@/lib/features"
import { quickChoices } from "@/lib/quick-create"

export const metadata: Metadata = { title: "New order" }

export default async function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  const ctx = await requirePermission({ order: ["write"] }).catch(() => redirect("/orders"))
  const sp = await searchParams
  const [{ customers, products, locations }, f] = await Promise.all([
    orderOptions(ctx),
    currentFeatures(),
  ])
  const preset =
    typeof sp.customer === "string" ? customers.find((c) => c.id === sp.customer) : undefined
  const canSetUp = customers.length === 0 && (await quickChoices()).includes("customer")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="New order" />
      {customers.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="No customers yet."
          description="Every order needs a customer."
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
          <OrderEditor
            id={null}
            customers={customers}
            products={products}
            locations={locations}
            initial={{
              customerId: preset?.id ?? "",
              orderDate: today(f.business.timeZone),
              requestedOn: "",
              locationId: locations.length === 1 ? (locations[0]?.id ?? "") : "",
              currency: f.business.currency,
              shippingAddress: preset?.address ?? "",
              notes: "",
              lines: [],
            }}
          />
        </Card>
      )}
    </div>
  )
}
