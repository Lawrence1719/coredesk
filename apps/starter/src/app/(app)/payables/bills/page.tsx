import { can, requirePermission } from "@templates/auth/guards"
import {
  BILL_STATUS_LABELS,
  BILL_STATUSES,
  type BillStatus,
  due,
  formatMoney,
  listBills,
} from "@templates/payables"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { BillStatusBadge } from "@/components/payables"

export const metadata: Metadata = { title: "Bills" }

export default async function BillsPage({ searchParams }: PageProps<"/payables/bills">) {
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const status = BILL_STATUSES.includes(sp.status as BillStatus)
    ? (sp.status as BillStatus)
    : undefined
  const supplier = typeof sp.supplier === "string" ? sp.supplier : undefined
  const [rows, canWrite] = await Promise.all([
    listBills(orgId, { status, supplierId: supplier }),
    can({ payable: ["write"] }),
  ])
  return (
    <>
      <PageHeader
        title="Bills"
        description="Supplier invoices, checked against what you ordered and received."
        actions={
          canWrite ? (
            <Link
              href="/payables/bills/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              Enter a bill
            </Link>
          ) : null
        }
      />
      <nav className="flex flex-wrap gap-1.5 text-xs" aria-label="Filter by status">
        <Link
          href="/payables/bills"
          className={`rounded-full border px-2.5 py-1 ${!status ? "bg-accent font-medium" : "hover:bg-accent"}`}
        >
          All
        </Link>
        {BILL_STATUSES.map((s) => (
          <Link
            key={s}
            href={`/payables/bills?status=${s}`}
            className={`rounded-full border px-2.5 py-1 ${status === s ? "bg-accent font-medium" : "hover:bg-accent"}`}
          >
            {BILL_STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No bills here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Bill</th>
                <th className="px-4 py-2 font-medium">Supplier</th>
                <th className="px-4 py-2 font-medium">Due</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 text-right font-medium">Owed</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(({ b, supplierName, orderNumber }) => (
                <tr key={b.id}>
                  <td className="px-4 py-2.5">
                    <Link href={`/payables/bills/${b.id}`} className="font-medium hover:underline">
                      {b.number} · {b.supplierRef}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {b.billDate}
                      {orderNumber && ` · ${orderNumber}`}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">{supplierName}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{b.dueDate}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatMoney(b.totalCents, b.currency)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {["approved", "partially_paid"].includes(b.status)
                      ? formatMoney(due(b), b.currency)
                      : "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <BillStatusBadge status={b.status} />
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
