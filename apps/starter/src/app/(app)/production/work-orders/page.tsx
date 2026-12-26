import { can, requirePermission } from "@coredesk/auth/guards"
import {
  formatQuantity,
  listWorkOrders,
  SOURCE_LABELS,
  STATUS_LABELS,
  WORK_ORDER_STATUSES,
  type WorkOrderStatus,
} from "@coredesk/production"
import { PageHeader } from "@coredesk/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ProductionScan } from "@/components/camera-scan"
import { WorkOrderStatusBadge } from "@/components/production"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Work orders" }

export default async function WorkOrdersPage({
  searchParams,
}: PageProps<"/production/work-orders">) {
  const { orgId, user } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const table = tableParams(sp)
  const raw = sp.status
  const status = WORK_ORDER_STATUSES.includes(raw as WorkOrderStatus)
    ? (raw as WorkOrderStatus)
    : undefined
  const [rows, canWrite] = await Promise.all([
    listWorkOrders(orgId, { user, table, status }),
    can({ production: ["write"] }),
  ])
  return (
    <>
      <PageHeader
        title="Work orders"
        description="Batches to make. Each one uses materials from stock and puts the product into stock."
        actions={
          <div className="flex flex-wrap gap-2">
            <ProductionScan />
            {canWrite ? (
              <Link
                href="/production/work-orders/new"
                className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
              >
                New work order
              </Link>
            ) : null}
          </div>
        }
      />

      <RecordTable
        filters={[
          {
            key: "status",
            label: "All statuses",
            options: WORK_ORDER_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
          },
        ]}
        scope={orgId}
        label="Work orders"
        {...pageInfo(table, rows)}
        search="Order, product or location…"
        empty="No work orders yet."
        emptyDescription={
          canWrite ? "Create a work order to start tracking production." : undefined
        }
        columns={[
          { key: "number", label: "Work order", sortable: true },
          { key: "product", label: "Product", sortable: true },
          { key: "made", label: "Made", sortable: true, numeric: true, secondary: true },
          { key: "due", label: "Due", sortable: true, secondary: true },
          { key: "status", label: "Status", sortable: true },
        ]}
        rows={rows.map(({ wo, productName, unit, locationName, orderNumber }) => {
          return {
            id: wo.id,
            label: wo.number,
            links: [{ label: "Open record", href: `/production/work-orders/${wo.id}` }],
            cells: {
              number: (
                <>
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
                </>
              ),
              product: productName,
              made: (
                <div className="text-right tabular-nums">
                  {formatQuantity(wo.producedMilli, unit)} /{" "}
                  {formatQuantity(wo.quantityMilli, unit)}
                </div>
              ),
              due: <div className="text-muted-foreground">{wo.dueOn ?? "—"}</div>,
              status: <WorkOrderStatusBadge status={wo.status} />,
            },
          }
        })}
      />
    </>
  )
}
