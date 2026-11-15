import { requirePermission } from "@templates/auth/guards"
import { formatMoney, listPayments, METHOD_LABELS } from "@templates/payables"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

export const metadata: Metadata = { title: "Supplier payments" }

export default async function PaymentsPage() {
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const rows = await listPayments(orgId)
  return (
    <>
      <PageHeader
        title="Payments"
        description="Money paid to suppliers. Each one is money out on the ledger."
      />
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Paid on</th>
                <th className="px-4 py-2 font-medium">Supplier</th>
                <th className="px-4 py-2 font-medium">Bill</th>
                <th className="px-4 py-2 font-medium">How</th>
                <th className="px-4 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(({ p, supplierName, billNumber }) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                    {p.paidOn}
                  </td>
                  <td className="px-4 py-2.5">{supplierName}</td>
                  <td className="px-4 py-2.5">
                    <Link href={`/payables/bills/${p.billId}`} className="hover:underline">
                      {billNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5">
                    {METHOD_LABELS[p.method]}
                    {p.reference && <span className="text-muted-foreground"> · {p.reference}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatMoney(p.amountCents, p.currency)}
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
