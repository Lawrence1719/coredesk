import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  listOrders,
  ORDER_STATUS_LABELS,
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
  RECEIVABLE,
} from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { OrderStatus } from "@/components/purchasing"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Purchase orders" }

export default async function OrdersPage({ searchParams }: PageProps<"/purchasing/orders">) {
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = (await searchParams).status
  const status =
    raw === "open"
      ? RECEIVABLE
      : PURCHASE_ORDER_STATUSES.includes(raw as PurchaseOrderStatus)
        ? (raw as PurchaseOrderStatus)
        : undefined
  const [rows, canOrder, f] = await Promise.all([
    listOrders(orgId, { status }),
    can({ purchase: ["order"] }),
    currentFeatures(),
  ])
  const filters: [string, string][] = [
    ["open", "On the way"],
    ...PURCHASE_ORDER_STATUSES.map((s) => [s, ORDER_STATUS_LABELS[s]] as [string, string]),
  ]
  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="What you've ordered from suppliers, and what has arrived."
        actions={
          canOrder && !f.purchasing.requireRequest ? (
            <Link
              href="/purchasing/orders/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              New purchase order
            </Link>
          ) : null
        }
      />
      <nav className="flex flex-wrap gap-1.5 text-xs" aria-label="Filter by status">
        <Link
          href="/purchasing/orders"
          className={`rounded-full border px-2.5 py-1 ${!raw ? "bg-accent font-medium" : "hover:bg-accent"}`}
        >
          All
        </Link>
        {filters.map(([s, label]) => (
          <Link
            key={s}
            href={`/purchasing/orders?status=${s}`}
            className={`rounded-full border px-2.5 py-1 ${raw === s ? "bg-accent font-medium" : "hover:bg-accent"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No orders here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Order</th>
                <th className="px-4 py-2 font-medium">Supplier</th>
                <th className="px-4 py-2 font-medium">Expected</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(({ po, supplierName }) => (
                <tr key={po.id}>
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/purchasing/orders/${po.id}`}
                      className="font-medium hover:underline"
                    >
                      {po.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{po.orderDate}</span>
                  </td>
                  <td className="px-4 py-2.5">{supplierName}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{po.expectedOn ?? "—"}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatMoney(po.totalCents, po.currency)}
                  </td>
                  <td className="px-4 py-2.5">
                    <OrderStatus status={po.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
