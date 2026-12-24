import { requirePermission } from "@templates/auth/guards"
import { formatMoney, listPayments, METHOD_LABELS } from "@templates/payables"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Supplier payments" }

export default async function PaymentsPage({ searchParams }: PageProps<"/payables/payments">) {
  const sp = await searchParams
  const table = tableParams(sp)
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const rows = await listPayments(orgId, { table })
  return (
    <>
      <PageHeader
        title="Payments"
        description="Money paid to suppliers. Each one is money out on the ledger."
      />
      <RecordTable
        scope={orgId}
        label="Payments"
        {...pageInfo(table, rows)}
        search="Supplier, bill or reference…"
        empty="No payments yet."
        columns={[
          { key: "paid", label: "Paid on", sortable: true, secondary: true },
          { key: "supplier", label: "Supplier", sortable: true },
          { key: "bill", label: "Bill", sortable: true, secondary: true },
          { key: "method", label: "How", sortable: true, secondary: true },
          { key: "amount", label: "Amount", sortable: true, numeric: true },
        ]}
        rows={rows.map(({ p, supplierName, billNumber }) => {
          return {
            id: p.id,
            label: billNumber,
            links: [{ label: "Open bill", href: `/payables/bills/${p.billId}` }],
            cells: {
              paid: <div className="whitespace-nowrap text-muted-foreground">{p.paidOn}</div>,
              supplier: supplierName,
              bill: (
                <>
                  <Link href={`/payables/bills/${p.billId}`} className="hover:underline">
                    {billNumber}
                  </Link>
                </>
              ),
              method: (
                <>
                  {METHOD_LABELS[p.method]}
                  {p.reference && <span className="text-muted-foreground"> · {p.reference}</span>}
                </>
              ),
              amount: (
                <div className="text-right tabular-nums">
                  {formatMoney(p.amountCents, p.currency)}
                </div>
              ),
            },
          }
        })}
      />
    </>
  )
}
