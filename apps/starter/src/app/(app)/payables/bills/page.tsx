import { can, requirePermission } from "@templates/auth/guards"
import {
  BILL_STATUS_LABELS,
  BILL_STATUSES,
  type BillStatus,
  due,
  formatMoney,
  listBills,
  PAYABLE,
} from "@templates/payables"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { BillStatusBadge } from "@/components/payables"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Bills" }

export default async function BillsPage({ searchParams }: PageProps<"/payables/bills">) {
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const table = tableParams(sp)
  const status =
    sp.status === "payable"
      ? PAYABLE
      : BILL_STATUSES.includes(sp.status as BillStatus)
        ? (sp.status as BillStatus)
        : undefined
  const supplier = typeof sp.supplier === "string" ? sp.supplier : undefined
  const [rows, canWrite] = await Promise.all([
    listBills(orgId, { table, status, supplierId: supplier }),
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

      <RecordTable
        filters={[
          {
            key: "status",
            label: "All statuses",
            options: [
              { value: "payable", label: "Bills to pay" },
              ...BILL_STATUSES.map((value) => ({ value, label: BILL_STATUS_LABELS[value] })),
            ],
          },
        ]}
        scope={orgId}
        label="Bills"
        {...pageInfo(table, rows)}
        search="Bill, supplier or order…"
        empty="No bills yet."
        columns={[
          { key: "number", label: "Bill", sortable: true },
          { key: "supplier", label: "Supplier", sortable: true, secondary: true },
          { key: "due", label: "Due", sortable: true, secondary: true },
          { key: "total", label: "Total", sortable: true, numeric: true, secondary: true },
          { key: "owed", label: "Owed", numeric: true },
          { key: "status", label: "Status", sortable: true },
        ]}
        rows={rows.map(({ b, supplierName, orderNumber }) => {
          return {
            id: b.id,
            label: b.number,
            links: [{ label: "Open record", href: `/payables/bills/${b.id}` }],
            cells: {
              number: (
                <>
                  <Link href={`/payables/bills/${b.id}`} className="font-medium hover:underline">
                    {b.number} · {b.supplierRef}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {b.billDate}
                    {orderNumber && ` · ${orderNumber}`}
                  </span>
                </>
              ),
              supplier: supplierName,
              due: <div className="text-muted-foreground">{b.dueDate}</div>,
              total: (
                <div className="text-right tabular-nums">
                  {formatMoney(b.totalCents, b.currency)}
                </div>
              ),
              owed: (
                <div className="text-right tabular-nums">
                  {["approved", "partially_paid"].includes(b.status)
                    ? formatMoney(due(b), b.currency)
                    : "—"}
                </div>
              ),
              status: <BillStatusBadge status={b.status} />,
            },
          }
        })}
      />
    </>
  )
}
