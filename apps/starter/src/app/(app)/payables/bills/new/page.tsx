import { requirePermission } from "@templates/auth/guards"
import { billFromOrder } from "@templates/payables"
import { supplierOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { BillEditor } from "@/components/payables"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Enter a bill" }

export default async function NewBillPage({ searchParams }: PageProps<"/payables/bills/new">) {
  const { orgId } = await requirePermission({ payable: ["write"] }).catch(() =>
    redirect("/payables"),
  )
  const sp = await searchParams
  const [suppliers, f, fromOrder] = await Promise.all([
    supplierOptions(orgId),
    currentFeatures(),
    typeof sp.po === "string" ? billFromOrder(orgId, sp.po) : Promise.resolve(null),
  ])
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: f.business.timeZone,
    dateStyle: "short",
  }).format(new Date())
  return (
    <>
      <PageHeader
        title="Enter a bill"
        description={
          fromOrder
            ? `From ${fromOrder.supplierName}, against ${fromOrder.order.number}.`
            : "A supplier's invoice. Bills against a purchase order are checked against it."
        }
      />
      {suppliers.length === 0 ? (
        <Card className="text-sm">
          <Link href="/purchasing/suppliers/new" className="underline underline-offset-2">
            Add a supplier
          </Link>{" "}
          first.
        </Card>
      ) : (
        <Card>
          {fromOrder && fromOrder.lines.length === 0 && (
            <p className="mb-4 text-sm text-muted-foreground">
              Everything that arrived on {fromOrder.order.number} is already billed.
            </p>
          )}
          <BillEditor
            id={null}
            suppliers={suppliers}
            orderNumber={fromOrder?.order.number}
            initial={{
              supplierId: fromOrder?.order.supplierId ?? "",
              supplierRef: "",
              purchaseOrderId: fromOrder?.order.id ?? "",
              billDate: today,
              dueDate: "",
              currency: fromOrder?.order.currency ?? f.business.currency,
              tax: "0",
              notes: "",
              lines: fromOrder?.lines ?? [],
            }}
          />
        </Card>
      )}
    </>
  )
}
