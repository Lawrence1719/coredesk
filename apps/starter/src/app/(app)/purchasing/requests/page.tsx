import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  listRequests,
  REQUEST_STATUS_LABELS,
  REQUISITION_STATUSES,
  type RequisitionStatus,
} from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { RequestStatus } from "@/components/purchasing"

export const metadata: Metadata = { title: "Purchase requests" }

export default async function RequestsPage({ searchParams }: PageProps<"/purchasing/requests">) {
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = (await searchParams).status
  const status = REQUISITION_STATUSES.includes(raw as RequisitionStatus)
    ? (raw as RequisitionStatus)
    : undefined
  const [rows, canRequest] = await Promise.all([
    listRequests(orgId, { status }),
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
      <nav className="flex flex-wrap gap-1.5 text-xs" aria-label="Filter by status">
        <Link
          href="/purchasing/requests"
          className={`rounded-full border px-2.5 py-1 ${!status ? "bg-accent font-medium" : "hover:bg-accent"}`}
        >
          All
        </Link>
        {REQUISITION_STATUSES.map((s) => (
          <Link
            key={s}
            href={`/purchasing/requests?status=${s}`}
            className={`rounded-full border px-2.5 py-1 ${status === s ? "bg-accent font-medium" : "hover:bg-accent"}`}
          >
            {REQUEST_STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No requests here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Request</th>
                <th className="px-4 py-2 font-medium">Asked by</th>
                <th className="px-4 py-2 text-right font-medium">Estimate</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(({ r, requesterName, departmentName, lines }) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5">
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
                  </td>
                  <td className="px-4 py-2.5">
                    {requesterName ??
                      (r.source === "low_stock" ? "Low stock (automatic)" : "Someone")}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatMoney(r.estimatedTotalCents, r.currency)}
                  </td>
                  <td className="px-4 py-2.5">
                    <RequestStatus status={r.status} />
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
