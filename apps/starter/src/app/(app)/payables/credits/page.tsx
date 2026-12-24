import { can, requirePermission } from "@templates/auth/guards"
import { formatMoney, listCredits, uncreditedReturns } from "@templates/payables"
import { supplierOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { CreditForm } from "@/components/payables"
import { RecordTable } from "@/components/record-table"
import { currentFeatures } from "@/lib/features"
import { calculatedPage, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Supplier credits" }

export default async function CreditsPage({ searchParams }: PageProps<"/payables/credits">) {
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
  const { rows: visible, pagination } = calculatedPage(
    credits,
    tableParams(await searchParams),
    (c) => [c.number, c.supplierName, c.reason, c.returnNumber].join(" "),
    {
      number: (c) => c.number,
      supplier: (c) => c.supplierName,
      amount: (c) => c.amountCents,
      left: (c) => c.leftCents,
    },
  )
  return (
    <>
      <PageHeader
        title="Credits"
        description="What suppliers owe back, usually for returned goods. Use a credit on one of their bills to pay less."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <RecordTable
          scope={orgId}
          label="Credits"
          {...pagination}
          search="Credit, reason or supplier…"
          empty="No credits yet."
          columns={[
            { key: "number", label: "Credit", sortable: true },
            { key: "supplier", label: "Supplier", sortable: true },
            { key: "amount", label: "Amount", sortable: true, numeric: true, secondary: true },
            { key: "left", label: "Left", sortable: true, numeric: true },
          ]}
          rows={visible.map((c) => {
            return {
              id: c.id,
              label: c.number,
              cells: {
                number: (
                  <>
                    <span className="font-medium">{c.number}</span>
                    <span className="block text-xs text-muted-foreground">
                      {c.creditedOn} · {c.reason}
                      {c.returnNumber && ` · for ${c.returnNumber}`}
                    </span>
                  </>
                ),
                supplier: c.supplierName,
                amount: (
                  <div className="text-right tabular-nums">
                    {formatMoney(c.amountCents, c.currency)}
                  </div>
                ),
                left: (
                  <div className="text-right tabular-nums">
                    {formatMoney(c.leftCents, c.currency)}
                  </div>
                ),
              },
            }
          })}
        />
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
