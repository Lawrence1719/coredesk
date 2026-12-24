import { can, requirePermission } from "@templates/auth/guards"
import { today } from "@templates/core"
import {
  due,
  formatMoney,
  formatQuantity,
  getBill,
  listCredits,
  METHOD_LABELS,
  PAYABLE,
} from "@templates/payables"
import { supplierOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ApprovalTrail } from "@/components/approvals"
import {
  ApplyCredit,
  BillActions,
  BillEditor,
  BillStatusBadge,
  DeletePayment,
  PayForm,
  ReleaseHold,
} from "@/components/payables"
import { RecordDetail } from "@/components/record-detail"
import { currentFeatures } from "@/lib/features"
import { billFlow } from "@/lib/record-workflows"

export const metadata: Metadata = { title: "Bill" }

export default async function BillPage({ params }: PageProps<"/payables/bills/[id]">) {
  const { id } = await params
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const b = await getBill(orgId, id)
  if (!b) notFound()
  const [canWrite, canPay, canManage, suppliers, credits, f] = await Promise.all([
    can({ payable: ["write"] }),
    can({ payable: ["pay"] }),
    can({ payable: ["manage"] }),
    supplierOptions(orgId),
    listCredits(orgId, { supplierId: b.supplierId, open: true }),
    currentFeatures(),
  ])
  const canSeeOrder =
    b.purchaseOrderId && f.modules.purchasing && (await can({ purchase: ["read"] }))
  const canRelease = canManage && f.payables.onMismatch === "hold"
  const owed = due(b)
  const editable = canWrite && (b.status === "draft" || b.status === "on_hold")
  const usableCredits = credits.filter((c) => c.currency === b.currency)

  return (
    <>
      <div className="flex flex-wrap gap-4">
        <Link href="/payables/bills" className="text-sm text-muted-foreground hover:underline">
          ← Bills
        </Link>
        {canSeeOrder && (
          <Link
            href={`/purchasing/orders/${b.purchaseOrderId}`}
            className="text-sm hover:underline"
          >
            View order {b.orderNumber}
          </Link>
        )}
      </div>
      <PageHeader
        title={`${b.number} · ${b.supplierName}`}
        description={`Their invoice ${b.supplierRef} · billed ${b.billDate} · due ${b.dueDate}${b.orderNumber ? ` · against ${b.orderNumber}` : ""}`}
        actions={
          <BillActions
            id={b.id}
            status={b.status}
            canWrite={canWrite}
            canManage={canManage}
            hasMoney={b.paidCents + b.creditedCents > 0}
          />
        }
      />

      <RecordDetail
        workflow={billFlow(b)}
        type="supplier_bill"
        id={id}
        events={[
          { at: b.createdAt, label: "Bill created" },
          { at: b.approvedAt, label: "Approved" },
          { at: b.paidAt, label: "Paid" },
          { at: b.holdReleasedAt, label: "Hold released" },
        ]}
      >
        {b.status === "on_hold" && (
          <Card className="grid gap-3 border-danger/40 bg-danger/5 p-5">
            <div>
              <h2 className="font-semibold text-danger">On hold: this bill doesn&apos;t match</h2>
              <ul className="mt-2 list-disc pl-5 text-sm">
                {b.matchIssues.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
            <p className="text-sm text-muted-foreground">
              Correct the bill or record the missing delivery, then check again.
              {canRelease && " You can also accept these differences with a reason."}
            </p>
            {canRelease && <ReleaseHold id={b.id} />}
          </Card>
        )}
        {b.holdReleasedAt && (
          <Card className="text-sm">
            Released from hold by {b.releasedByName ?? "someone"}: &ldquo;{b.holdNote}&rdquo;
          </Card>
        )}

        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {formatMoney(b.totalCents, b.currency)}
              </p>
              {PAYABLE.includes(b.status) && (
                <p className="text-sm text-muted-foreground">
                  {formatMoney(owed, b.currency)} still owed
                </p>
              )}
            </div>
            <BillStatusBadge status={b.status} />
          </div>
          {b.voidReason && <p className="text-sm text-muted-foreground">Void: {b.voidReason}</p>}
          {editable ? (
            <BillEditor
              id={b.id}
              suppliers={suppliers}
              orderNumber={b.orderNumber}
              initial={{
                supplierId: b.supplierId,
                supplierRef: b.supplierRef,
                purchaseOrderId: b.purchaseOrderId ?? "",
                billDate: b.billDate,
                dueDate: b.dueDate,
                currency: b.currency,
                tax: (b.taxCents / 100).toFixed(2),
                notes: b.notes ?? "",
                lines: b.lines,
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Item</th>
                    <th className="py-2 pr-4 text-right font-medium">Qty</th>
                    <th className="py-2 pr-4 text-right font-medium">Unit price</th>
                    <th className="py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {b.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-4">{l.description}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatQuantity(l.quantityMilli, l.unit)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatMoney(l.unitCostCents, b.currency)}
                        {l.orderCost !== null && l.orderCost !== l.unitCostCents && (
                          <span className="block text-xs text-muted-foreground">
                            ordered at {formatMoney(l.orderCost, b.currency)}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatMoney(l.lineTotalCents, b.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="text-sm">
                  {b.taxCents > 0 && (
                    <tr>
                      <td colSpan={3} className="pt-2 text-right text-muted-foreground">
                        Tax
                      </td>
                      <td className="pt-2 text-right tabular-nums">
                        {formatMoney(b.taxCents, b.currency)}
                      </td>
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          )}
        </Card>

        {b.approval && (
          <Card className="grid gap-3 p-5">
            <h2 className="font-semibold">Approval</h2>
            <ApprovalTrail approval={b.approval} />
          </Card>
        )}

        {(PAYABLE.includes(b.status) || b.payments.length > 0 || b.credits.length > 0) && (
          <Card className="grid gap-4 p-5">
            <h2 className="font-semibold">Payments and credits</h2>
            {(b.payments.length > 0 || b.credits.length > 0) && (
              <ul className="divide-y text-sm">
                {b.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{p.number}</span> · {METHOD_LABELS[p.method]} ·{" "}
                      {p.paidOn}
                      {p.reference && ` · ${p.reference}`}
                      {p.byName && <span className="text-muted-foreground"> · {p.byName}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">{formatMoney(p.amountCents, p.currency)}</span>
                      {canManage && b.status !== "void" && <DeletePayment id={p.id} />}
                    </span>
                  </li>
                ))}
                {b.credits.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{c.creditNumber}</span> · credit · {c.reason}
                    </span>
                    <span className="tabular-nums">{formatMoney(c.amountCents, b.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            {PAYABLE.includes(b.status) && canPay && (
              <>
                <ApplyCredit
                  billId={b.id}
                  credits={usableCredits.map((c) => ({
                    id: c.id,
                    number: c.number,
                    leftCents: c.leftCents,
                    currency: c.currency,
                    reason: c.reason,
                  }))}
                />
                <PayForm
                  key={owed}
                  paidOn={today(f.business.timeZone)}
                  billLabel={`${b.number} · ${b.supplierName} · ${b.supplierRef}`}
                  billId={b.id}
                  dueCents={owed}
                  currency={b.currency}
                />
              </>
            )}
          </Card>
        )}
      </RecordDetail>
    </>
  )
}
