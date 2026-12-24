import { can, requirePermission } from "@templates/auth/guards"
import { today } from "@templates/core"
import { billFromOrder } from "@templates/payables"
import { supplierOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { BillEditor } from "@/components/payables"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Enter a bill" }

export default async function NewBillPage({ searchParams }: PageProps<"/payables/bills/new">) {
  const { orgId } = await requirePermission({ payable: ["write"] }).catch(() =>
    redirect("/payables"),
  )
  const sp = await searchParams
  const f = await currentFeatures()
  if (
    sp.po !== undefined &&
    (typeof sp.po !== "string" || !f.modules.purchasing || !(await can({ purchase: ["read"] })))
  )
    notFound()
  const [suppliers, fromOrder] = await Promise.all([
    supplierOptions(orgId),
    typeof sp.po === "string" ? billFromOrder(orgId, sp.po) : null,
  ])
  if (sp.po !== undefined && !fromOrder) notFound()
  if (fromOrder && !fromOrder.lines.length)
    return (
      <EmptyState
        className="rounded-xl border"
        title="Nothing left to bill."
        description="Check deliveries and existing bills, including drafts, before entering another invoice."
        actions={
          <Link
            href={`/purchasing/orders/${fromOrder.order.id}`}
            className="underline underline-offset-4"
          >
            Back to {fromOrder.order.number}
          </Link>
        }
      />
    )
  const canSetUp =
    suppliers.length === 0 && f.modules.purchasing && (await can({ purchase: ["order"] }))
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
        <EmptyState
          className="rounded-xl border"
          title="No suppliers yet."
          description="You need a supplier before entering a bill."
          actions={
            canSetUp ? (
              <Link href="/purchasing/suppliers/new" className="underline underline-offset-4">
                Add a supplier
              </Link>
            ) : (
              <span className="text-muted-foreground">Ask a teammate to add a supplier first.</span>
            )
          }
        />
      ) : (
        <Card>
          <BillEditor
            id={null}
            suppliers={suppliers}
            orderNumber={fromOrder?.order.number}
            initial={{
              supplierId: fromOrder?.order.supplierId ?? "",
              supplierRef: "",
              purchaseOrderId: fromOrder?.order.id ?? "",
              billDate: today(f.business.timeZone),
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
