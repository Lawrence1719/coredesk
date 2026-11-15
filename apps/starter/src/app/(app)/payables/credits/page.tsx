import { can, requirePermission } from "@templates/auth/guards"
import { formatMoney, listCredits, uncreditedReturns } from "@templates/payables"
import { supplierOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { CreditForm } from "@/components/payables"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Supplier credits" }

export default async function CreditsPage() {
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const [credits, returns, suppliers, canWrite, f] = await Promise.all([
    listCredits(orgId),
    uncreditedReturns(orgId),
    supplierOptions(orgId),
    can({ payable: ["write"] }),
    currentFeatures(),
  ])
  return (
    <>
      <PageHeader
        title="Credits"
        description="What suppliers owe back, usually for returned goods. Use a credit on one of their bills to pay less."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className="overflow-x-auto p-0">
          {credits.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No credits yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Credit</th>
                  <th className="px-4 py-2 font-medium">Supplier</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  <th className="px-4 py-2 text-right font-medium">Left</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {credits.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{c.number}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.creditedOn} · {c.reason}
                        {c.returnNumber && ` · for ${c.returnNumber}`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">{c.supplierName}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatMoney(c.amountCents, c.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatMoney(c.leftCents, c.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        {canWrite && (
          <Card className="grid content-start gap-4 p-5">
            <div>
              <h2 className="font-semibold">Record a credit</h2>
              {returns.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  {returns.length} return{returns.length === 1 ? "" : "s"} not credited yet.
                </p>
              )}
            </div>
            <CreditForm
              suppliers={suppliers}
              currency={f.business.currency}
              returns={returns.map(({ r, supplierName }) => ({
                id: r.id,
                number: r.number,
                supplierId: r.supplierId,
                supplierName,
                totalCents: r.totalCents,
                currency: r.currency,
              }))}
            />
          </Card>
        )}
      </div>
    </>
  )
}
