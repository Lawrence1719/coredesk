import { can, requirePermission } from "@templates/auth/guards"
import {
  formatQuantity,
  listWorkOrders,
  SOURCE_LABELS,
  STATUS_LABELS,
  WORK_ORDER_STATUSES,
  type WorkOrderStatus,
} from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { WorkOrderStatusBadge } from "@/components/production"

export const metadata: Metadata = { title: "Work orders" }

export default async function WorkOrdersPage({
  searchParams,
}: PageProps<"/production/work-orders">) {
  const { orgId } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = (await searchParams).status
  const status = WORK_ORDER_STATUSES.includes(raw as WorkOrderStatus)
    ? (raw as WorkOrderStatus)
    : undefined
  const [rows, canWrite] = await Promise.all([
    listWorkOrders(orgId, { status }),
    can({ production: ["write"] }),
  ])
  return (
    <>
      <PageHeader
        title="Work orders"
        description="Batches to make. Each one uses materials from stock and puts the product into stock."
        actions={
          canWrite ? (
            <Link
              href="/production/work-orders/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              New work order
            </Link>
          ) : null
        }
      />
      <nav className="flex flex-wrap gap-1.5 text-xs" aria-label="Filter by status">
        <Link
          href="/production/work-orders"
          className={`rounded-full border px-2.5 py-1 ${!status ? "bg-accent font-medium" : "hover:bg-accent"}`}
        >
          All
        </Link>
        {WORK_ORDER_STATUSES.map((s) => (
          <Link
            key={s}
            href={`/production/work-orders?status=${s}`}
            className={`rounded-full border px-2.5 py-1 ${status === s ? "bg-accent font-medium" : "hover:bg-accent"}`}
          >
            {STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No work orders here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Work order</th>
                <th className="px-4 py-2 font-medium">Product</th>
                <th className="px-4 py-2 text-right font-medium">Made</th>
                <th className="px-4 py-2 font-medium">Due</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(({ wo, productName, unit, locationName, orderNumber }) => (
                <tr key={wo.id}>
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/production/work-orders/${wo.id}`}
                      className="font-medium hover:underline"
                    >
                      {wo.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {SOURCE_LABELS[wo.source]}
                      {orderNumber && ` · ${orderNumber}`} · {locationName}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">{productName}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatQuantity(wo.producedMilli, unit)} /{" "}
                    {formatQuantity(wo.quantityMilli, unit)}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{wo.dueOn ?? "—"}</td>
                  <td className="px-4 py-2.5">
                    <WorkOrderStatusBadge status={wo.status} />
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
