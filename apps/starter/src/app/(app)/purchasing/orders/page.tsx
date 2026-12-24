import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  listOrders,
  ORDER_STATUS_LABELS,
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
  RECEIVABLE,
} from "@templates/purchasing"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { OrderStatus } from "@/components/purchasing"
import { RecordTable } from "@/components/record-table"
import { currentFeatures } from "@/lib/features"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Purchase orders" }

export default async function OrdersPage({ searchParams }: PageProps<"/purchasing/orders">) {
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const table = tableParams(sp)
  const raw = sp.status
  const status =
    raw === "open"
      ? RECEIVABLE
      : PURCHASE_ORDER_STATUSES.includes(raw as PurchaseOrderStatus)
        ? (raw as PurchaseOrderStatus)
        : undefined
  const [rows, canOrder, f] = await Promise.all([
    listOrders(orgId, { table, status }),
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

      <RecordTable
        filters={[
          {
            key: "status",
            label: "All statuses",
            options: filters.map(([value, label]) => ({ value, label })),
          },
        ]}
        scope={orgId}
        label="Purchase orders"
        {...pageInfo(table, rows)}
        search="Order or supplier…"
        empty="No purchase orders yet."
        columns={[
          { key: "number", label: "Order", sortable: true },
          { key: "supplier", label: "Supplier", sortable: true, secondary: true },
          { key: "expected", label: "Expected", sortable: true, secondary: true },
          { key: "total", label: "Total", sortable: true, numeric: true },
          { key: "status", label: "Status", sortable: true },
        ]}
        rows={rows.map(({ po, supplierName }) => {
          return {
            id: po.id,
            label: po.number,
            links: [{ label: "Open record", href: `/purchasing/orders/${po.id}` }],
            cells: {
              number: (
                <>
                  <Link
                    href={`/purchasing/orders/${po.id}`}
                    className="font-medium hover:underline"
                  >
                    {po.number}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{po.orderDate}</span>
                </>
              ),
              supplier: supplierName,
              expected: <div className="text-muted-foreground">{po.expectedOn ?? "—"}</div>,
              total: (
                <div className="text-right tabular-nums">
                  {formatMoney(po.totalCents, po.currency)}
                </div>
              ),
              status: <OrderStatus status={po.status} />,
            },
          }
        })}
      />
    </>
  )
}
