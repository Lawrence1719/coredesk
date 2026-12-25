import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  formatQuantity,
  getRequest,
  lineTotal,
  purchasingOptions,
} from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ApprovalTrail } from "@/components/approvals"
import {
  OrderFromRequest,
  QuoteActions,
  QuoteForm,
  RequestActions,
  RequestEditor,
  RequestStatus,
} from "@/components/purchasing"
import { RecordDetail } from "@/components/record-detail"
import { requestFlow } from "@/lib/record-workflows"

export const metadata: Metadata = { title: "Purchase request" }

export default async function RequestPage({ params }: PageProps<"/purchasing/requests/[id]">) {
  const { id } = await params
  const { user, orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const r = await getRequest(orgId, id)
  if (!r) notFound()
  const [canRequest, canOrder, canManage, options] = await Promise.all([
    can({ purchase: ["request"] }),
    can({ purchase: ["order"] }),
    can({ purchase: ["manage"] }),
    purchasingOptions(orgId),
  ])
  const mine = !r.requestedBy || r.requestedBy === user.id
  const canEdit = canRequest && (mine || canManage)
  const allOrdered = r.lines.every((l) => l.order)
  const quotingOpen = r.status === "approved" && !r.lines.some((l) => l.order)

  return (
    <>
      <Link href="/purchasing/requests" className="text-sm text-muted-foreground hover:underline">
        ← Requests
      </Link>
      <PageHeader
        title={`${r.number} · ${r.title}`}
        description={`${r.requesterName ? `Asked by ${r.requesterName}` : "Added automatically for low stock"}${r.departmentName ? ` · ${r.departmentName}` : ""}${r.neededBy ? ` · needed by ${r.neededBy}` : ""}`}
        actions={<RequestActions id={r.id} status={r.status} canEdit={canEdit} />}
      />

      <RecordDetail
        workflow={requestFlow(r)}
        type="purchase_requisition"
        id={id}
        events={[
          { at: r.createdAt, label: "Requisition created" },
          { at: r.submittedAt, label: "Submitted for review" },
          { at: r.decidedAt, label: "Decision recorded" },
        ]}
      >
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {formatMoney(r.estimatedTotalCents, r.currency)}{" "}
              <span className="text-sm font-normal text-muted-foreground">estimated</span>
            </p>
            <RequestStatus status={r.status} />
          </div>
          {r.reason && (
            <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{r.reason}</p>
          )}
          {r.status === "draft" && canEdit ? (
            <RequestEditor
              id={r.id}
              products={options.products}
              suppliers={options.suppliers}
              departments={options.departments}
              prices={options.prices}
              initial={{
                title: r.title,
                reason: r.reason ?? "",
                departmentId: r.departmentId ?? "",
                neededBy: r.neededBy ?? "",
                currency: r.currency,
                lines: r.lines,
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Item</th>
                    <th className="py-2 pr-4 text-right font-medium">Qty</th>
                    <th className="py-2 pr-4 text-right font-medium">Estimate</th>
                    <th className="py-2 pr-4 font-medium">Supplier</th>
                    <th className="py-2 font-medium">Ordered</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {r.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-4">
                        {l.description}
                        {l.sku && (
                          <span className="ml-1 text-xs text-muted-foreground">{l.sku}</span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatQuantity(l.quantityMilli, l.unit)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatMoney(lineTotal(l.quantityMilli, l.estUnitCostCents), r.currency)}
                      </td>
                      <td className="py-2 pr-4">
                        {l.supplierName ?? (
                          <span className="text-muted-foreground">Not chosen</span>
                        )}
                      </td>
                      <td className="py-2">
                        {l.order ? (
                          <Link
                            href={`/purchasing/orders/${l.order.orderId}`}
                            className="underline underline-offset-2"
                          >
                            {l.order.orderNumber}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">Not yet</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {r.approval && (
          <Card className="grid gap-3 p-5">
            <h2 className="font-semibold">Approval</h2>
            <ApprovalTrail approval={r.approval} />
          </Card>
        )}

        {(r.quotePolicy.needed || r.quotes.length > 0) && (
          <Card className="grid gap-4 p-5">
            <div>
              <h2 className="font-semibold">Supplier quotes</h2>
              <p className="text-sm text-muted-foreground">
                {r.quotePolicy.needed
                  ? `This request needs at least ${r.quotePolicy.min} quote${r.quotePolicy.min === 1 ? "" : "s"}; choose one to order from.`
                  : "Optional here. A chosen quote sets the supplier and prices."}
              </p>
            </div>
            {r.quotes.length > 0 && (
              <ul className="divide-y text-sm">
                {r.quotes.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{q.supplierName}</span>
                      {q.status === "chosen" && (
                        <span className="ml-2 text-xs font-medium text-success">Chosen</span>
                      )}
                      {q.status === "declined" && (
                        <span className="ml-2 text-xs text-muted-foreground">Not chosen</span>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {q.reference && `Ref ${q.reference} · `}
                        {q.validUntil ? `valid until ${q.validUntil}` : "no expiry given"}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="font-semibold tabular-nums">
                        {formatMoney(q.totalCents, q.currency)}
                      </span>
                      {quotingOpen && (
                        <QuoteActions
                          quoteId={q.id}
                          chosen={q.status === "chosen"}
                          canEdit={canOrder}
                        />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {quotingOpen && canOrder && (
              <QuoteForm
                requestId={r.id}
                lines={r.lines}
                suppliers={options.suppliers}
                currency={r.currency}
              />
            )}
            {r.status !== "approved" && r.quotes.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Quotes are added once the request is approved.
              </p>
            )}
          </Card>
        )}

        {r.status === "approved" && !allOrdered && canOrder && (
          <Card className="grid gap-3 p-5">
            <div>
              <h2 className="font-semibold">Order it</h2>
              <p className="text-sm text-muted-foreground">
                {r.quotePolicy.chosen
                  ? "One purchase order to the chosen supplier, at the quoted prices."
                  : "One draft purchase order per supplier. Check them before submitting."}
              </p>
            </div>
            <OrderFromRequest requestId={r.id} locations={options.locations} />
          </Card>
        )}
      </RecordDetail>
    </>
  )
}
