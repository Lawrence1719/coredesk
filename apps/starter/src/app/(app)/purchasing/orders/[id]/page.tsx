import { can, requirePermission } from "@templates/auth/guards"
import { today } from "@templates/core"
import { billFromOrder, due, listBills, PAYABLE } from "@templates/payables"
import {
  formatMoney,
  formatQuantity,
  getOrder,
  lineTotal,
  purchasingOptions,
  RECEIVABLE,
} from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ApprovalTrail } from "@/components/approvals"
import { DocumentLink } from "@/components/document-link"
import { BillStatusBadge } from "@/components/payables"
import {
  OrderStatus,
  PurchaseOrderActions,
  PurchaseOrderEditor,
  ReceiveForm,
  ReturnForm,
} from "@/components/purchasing"
import { RecordDetail } from "@/components/record-detail"
import { currentFeatures } from "@/lib/features"
import { purchaseFlow } from "@/lib/record-workflows"

export const metadata: Metadata = { title: "Purchase order" }

export default async function PurchaseOrderPage({ params }: PageProps<"/purchasing/orders/[id]">) {
  const { id } = await params
  const { orgId, user } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const po = await getOrder(orgId, id)
  if (!po) notFound()
  const [canOrder, canReceive, canManage, options, f] = await Promise.all([
    can({ purchase: ["order"] }),
    can({ purchase: ["receive"] }),
    can({ purchase: ["manage"] }),
    purchasingOptions(orgId, user),
    currentFeatures(),
  ])
  const showBills =
    !["draft", "pending_approval", "cancelled"].includes(po.status) &&
    f.modules.payables &&
    (await can({ payable: ["read"] }))
  const canBill = showBills && (await can({ payable: ["write"] }))
  const [bills, nextBill] = await Promise.all([
    showBills ? listBills(orgId, { purchaseOrderId: po.id }) : [],
    canBill ? billFromOrder(orgId, po.id) : null,
  ])
  const billable =
    nextBill?.lines.reduce((sum, l) => sum + lineTotal(l.quantityMilli, l.unitCostCents), 0) ?? 0
  const needsInventory =
    !f.modules.inventory && po.lines.some((l) => l.productId && l.acceptedMilli < l.quantityMilli)
  const defaultLocationId = options.locations.some((l) => l.id === po.locationId)
    ? po.locationId
    : null
  const hasArrivals = po.lines.some((l) => l.acceptedMilli + l.rejectedMilli > 0)
  const unit = new Map(po.lines.map((l) => [l.id, l]))

  return (
    <>
      <Link href="/purchasing/orders" className="text-sm text-muted-foreground hover:underline">
        ← Orders
      </Link>
      <PageHeader
        title={`${po.number} · ${po.supplierName}`}
        description={`Ordered ${po.orderDate}${po.expectedOn ? ` · expected ${po.expectedOn}` : ""} · pays after ${po.paymentTermsDays} days${po.requestNumber ? ` · from ${po.requestNumber}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <DocumentLink kind="purchase" id={po.id} />
            <PurchaseOrderActions
              id={po.id}
              status={po.status}
              canOrder={canOrder}
              hasArrivals={hasArrivals}
            />
          </div>
        }
      />

      <RecordDetail
        workflow={purchaseFlow(po)}
        type="purchase_order"
        id={id}
        events={[
          { at: po.createdAt, label: "Purchase order created" },
          { at: po.approvedAt, label: "Approved" },
          { at: po.sentAt, label: "Sent to supplier" },
          { at: po.closedAt, label: "Closed" },
          ...po.receipts.map((r) => ({ id: r.id, at: r.createdAt, label: "Delivery received" })),
          ...po.returns.map((r) => ({ id: r.id, at: r.createdAt, label: "Goods returned" })),
        ]}
      >
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {formatMoney(po.totalCents, po.currency)}
            </p>
            <OrderStatus status={po.status} />
          </div>
          {po.cancelReason && (
            <p className="text-sm text-muted-foreground">Cancelled: {po.cancelReason}</p>
          )}
          {po.status === "draft" && canOrder ? (
            <PurchaseOrderEditor
              id={po.id}
              products={options.products}
              suppliers={options.suppliers}
              locations={options.locations}
              prices={options.prices}
              supplierLocked={!!po.requisitionId}
              initial={{
                supplierId: po.supplierId,
                locationId: po.locationId ?? "",
                orderDate: po.orderDate,
                expectedOn: po.expectedOn ?? "",
                currency: po.currency,
                notes: po.notes ?? "",
                lines: po.lines,
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Item</th>
                    <th className="py-2 pr-4 text-right font-medium">Ordered</th>
                    <th className="py-2 pr-4 text-right font-medium">Received</th>
                    <th className="py-2 pr-4 text-right font-medium">Unit cost</th>
                    <th className="py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {po.lines.map((l) => (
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
                        {formatQuantity(l.acceptedMilli, l.unit)}
                        {l.rejectedMilli > 0 && (
                          <span className="block text-xs text-danger">
                            {formatQuantity(l.rejectedMilli, l.unit)} rejected
                          </span>
                        )}
                        {l.returnedRejectedMilli + l.returnedStockMilli > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            {formatQuantity(l.returnedRejectedMilli + l.returnedStockMilli, l.unit)}{" "}
                            returned
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatMoney(l.unitCostCents, po.currency)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatMoney(l.lineTotalCents, po.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {po.notes && po.status !== "draft" && (
            <p className="text-sm text-muted-foreground">{po.notes}</p>
          )}
        </Card>

        {po.approval && (
          <Card className="grid gap-3 p-5">
            <h2 className="font-semibold">Approval</h2>
            <ApprovalTrail approval={po.approval} />
          </Card>
        )}

        {RECEIVABLE.includes(po.status) && canReceive && (
          <Card className="grid gap-4 p-5">
            <div>
              <h2 className="font-semibold">Receive a delivery</h2>
              <p className="text-sm text-muted-foreground">
                Accepted goods go into stock at the order&apos;s cost.
                {f.purchasing.receivingQc
                  ? " Rejected goods are recorded, not stocked, and still due."
                  : ""}
              </p>
            </div>
            {needsInventory ? (
              <p className="text-sm">Enable Inventory to receive stock products.</p>
            ) : !options.locations.length ? (
              <p className="text-sm">
                No receiving location is available. Ask an administrator to check your location
                access.
              </p>
            ) : (
              <ReceiveForm
                key={JSON.stringify(po.lines.map((l) => [l.id, l.acceptedMilli, l.rejectedMilli]))}
                receivedOn={today(f.business.timeZone)}
                orderId={po.id}
                lines={po.lines}
                locations={options.locations}
                defaultLocationId={defaultLocationId}
                qc={f.purchasing.receivingQc}
                partial={f.purchasing.partialReceipts}
              />
            )}
          </Card>
        )}

        {(po.receipts.length > 0 || po.returns.length > 0) && (
          <Card className="grid gap-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Deliveries and returns</h2>
              {canManage && hasArrivals && (
                <ReturnForm
                  orderId={po.id}
                  lines={po.lines}
                  locations={options.locations}
                  defaultLocationId={defaultLocationId}
                />
              )}
            </div>
            <ul className="divide-y text-sm">
              {po.receipts.map((r) => (
                <li key={r.id} className="grid gap-1 py-2">
                  <span>
                    <span className="font-medium">{r.number}</span> · received {r.receivedOn} into{" "}
                    {r.locationName}
                    {r.byName && ` by ${r.byName}`}
                    {r.deliveryNote && ` · delivery note ${r.deliveryNote}`}
                  </span>
                  <span className="text-muted-foreground">
                    {r.lines
                      .map((x) => {
                        const l = unit.get(x.purchaseOrderLineId)
                        const u = l?.unit ?? ""
                        return `${l?.description ?? "Item"}: ${formatQuantity(x.acceptedMilli, u)}${x.rejectedMilli ? ` (+${formatQuantity(x.rejectedMilli, u)} rejected: ${x.rejectReason})` : ""}`
                      })
                      .join(" · ")}
                  </span>
                </li>
              ))}
              {po.returns.map((r) => (
                <li key={r.id} className="grid gap-1 py-2">
                  <span>
                    <span className="font-medium">{r.number}</span> · returned{" "}
                    {formatMoney(r.totalCents, r.currency)}
                    {r.byName && ` by ${r.byName}`} ·{" "}
                    {r.status === "credited" ? "credited" : "awaiting credit"}
                  </span>
                  <span className="text-muted-foreground">{r.reason}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {showBills && (
          <Card className="grid gap-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Supplier bills</h2>
              {!!nextBill?.lines.length && (
                <Link
                  href={`/payables/bills/new?po=${po.id}`}
                  className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-accent"
                >
                  Enter bill
                </Link>
              )}
            </div>
            {nextBill && (
              <p className="text-sm text-muted-foreground">
                {nextBill.lines.length
                  ? `${formatMoney(billable, po.currency)} ready to bill before tax · ${nextBill.lines.map((l) => `${l.description}: ${formatQuantity(l.quantityMilli, l.unit)}`).join(" · ")}`
                  : f.payables.matching === "three_way" &&
                      !po.lines.some((l) => l.acceptedMilli > l.returnedStockMilli)
                    ? "No accepted goods to bill yet."
                    : bills.some(({ b }) => b.status === "draft")
                      ? "Existing bills and drafts cover all quantities ready to bill."
                      : f.payables.matching === "three_way"
                        ? "All accepted goods are billed."
                        : "All ordered items are billed."}
              </p>
            )}
            {bills.length === 0 ? (
              !nextBill && <EmptyState compact className="p-0" title="No bills yet." />
            ) : (
              <ul className="divide-y text-sm">
                {bills.map(({ b }) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/payables/bills/${b.id}`} className="hover:underline">
                      <span className="font-medium">{b.number}</span> · {b.supplierRef}
                    </Link>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">
                        {PAYABLE.includes(b.status)
                          ? `${formatMoney(due(b), b.currency)} due`
                          : formatMoney(b.totalCents, b.currency)}
                      </span>
                      <BillStatusBadge status={b.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </RecordDetail>
    </>
  )
}
