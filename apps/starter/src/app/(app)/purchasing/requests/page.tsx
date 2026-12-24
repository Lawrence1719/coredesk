import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  listRequests,
  REQUEST_STATUS_LABELS,
  REQUISITION_STATUSES,
  type RequisitionStatus,
} from "@templates/purchasing"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { RequestStatus } from "@/components/purchasing"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Purchase requests" }

export default async function RequestsPage({ searchParams }: PageProps<"/purchasing/requests">) {
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const table = tableParams(sp)
  const raw = sp.status
  const status = REQUISITION_STATUSES.includes(raw as RequisitionStatus)
    ? (raw as RequisitionStatus)
    : undefined
  const [rows, canRequest] = await Promise.all([
    listRequests(orgId, { table, status }),
    can({ purchase: ["request"] }),
  ])
  return (
    <>
      <PageHeader
        title="Purchase requests"
        description="Someone needs something bought. Approved requests become purchase orders."
        actions={
          canRequest ? (
            <Link
              href="/purchasing/requests/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              Ask for something
            </Link>
          ) : null
        }
      />

      <RecordTable
        filters={[
          {
            key: "status",
            label: "All statuses",
            options: REQUISITION_STATUSES.map((value) => ({
              value,
              label: REQUEST_STATUS_LABELS[value],
            })),
          },
        ]}
        scope={orgId}
        label="Purchase requests"
        {...pageInfo(table, rows)}
        search="Request, person or department…"
        empty="No purchase requests yet."
        emptyDescription={canRequest ? "Request the items your team needs to buy." : undefined}
        columns={[
          { key: "number", label: "Request", sortable: true },
          { key: "requester", label: "Asked by", sortable: true, secondary: true },
          { key: "estimate", label: "Estimate", sortable: true, numeric: true, secondary: true },
          { key: "status", label: "Status", sortable: true },
        ]}
        rows={rows.map(({ r, requesterName, departmentName, lines }) => {
          return {
            id: r.id,
            label: r.number,
            links: [{ label: "Open record", href: `/purchasing/requests/${r.id}` }],
            cells: {
              number: (
                <>
                  <Link
                    href={`/purchasing/requests/${r.id}`}
                    className="font-medium hover:underline"
                  >
                    {r.number} · {r.title}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {lines} item{lines === 1 ? "" : "s"}
                    {departmentName && ` · ${departmentName}`}
                    {r.neededBy && ` · needed by ${r.neededBy}`}
                  </span>
                </>
              ),
              requester:
                requesterName ?? (r.source === "low_stock" ? "Low stock (automatic)" : "Someone"),
              estimate: (
                <div className="text-right tabular-nums">
                  {formatMoney(r.estimatedTotalCents, r.currency)}
                </div>
              ),
              status: <RequestStatus status={r.status} />,
            },
          }
        })}
      />
    </>
  )
}
