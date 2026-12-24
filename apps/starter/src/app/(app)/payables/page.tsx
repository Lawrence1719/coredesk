import { can, requirePermission } from "@templates/auth/guards"
import { AGING_BUCKETS, AGING_LABELS, formatMoney, payablesSummary } from "@templates/payables"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Bills to pay" }

const todayIn = (tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, dateStyle: "short" }).format(new Date())

export default async function PayablesPage() {
  const { orgId } = await requirePermission({ payable: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const f = await currentFeatures()
  const today = todayIn(f.business.timeZone)
  const [sum, canWrite] = await Promise.all([
    payablesSummary(orgId, today),
    can({ payable: ["write"] }),
  ])
  return (
    <>
      <PageHeader
        title="Bills to pay"
        description="What the business owes suppliers, and when."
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
      {(sum.onHold > 0 || sum.waitingApproval > 0 || sum.drafts > 0) && (
        <div className="flex flex-wrap gap-2 text-sm">
          {sum.onHold > 0 && (
            <Link
              href="/payables/bills?status=on_hold"
              className="rounded-full border border-danger/40 px-3 py-1 text-danger hover:bg-danger/10"
            >
              {sum.onHold} on hold: don&apos;t match the order
            </Link>
          )}
          {sum.waitingApproval > 0 && (
            <Link
              href="/payables/bills?status=pending_approval"
              className="rounded-full border px-3 py-1 hover:bg-accent"
            >
              {sum.waitingApproval} waiting for approval
            </Link>
          )}
          {sum.drafts > 0 && (
            <Link
              href="/payables/bills?status=draft"
              className="rounded-full border px-3 py-1 hover:bg-accent"
            >
              {sum.drafts} draft{sum.drafts === 1 ? "" : "s"}
            </Link>
          )}
        </div>
      )}
      {sum.aging.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="Nothing owed."
          description="Approved bills appear here until they’re paid."
        />
      ) : (
        sum.aging.map((a) => (
          <Card key={a.currency} className="grid gap-4 p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Owed to suppliers</h2>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {formatMoney(a.total, a.currency)}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {AGING_BUCKETS.map((k) => (
                <div
                  key={k}
                  className={`rounded-lg border p-3 ${k !== "current" && a.buckets[k] > 0 ? "border-danger/40" : ""}`}
                >
                  <p className="text-xs text-muted-foreground">{AGING_LABELS[k]}</p>
                  <p
                    className={`mt-1 font-semibold tabular-nums ${k !== "current" && a.buckets[k] > 0 ? "text-danger" : ""}`}
                  >
                    {formatMoney(a.buckets[k], a.currency)}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        ))
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="grid content-start gap-3 p-5">
          <h2 className="font-semibold">Due in the next week</h2>
          {sum.dueSoon.length === 0 ? (
            <EmptyState compact className="p-0" title="Nothing due." />
          ) : (
            <ul className="divide-y text-sm">
              {sum.dueSoon.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/payables/bills/${b.id}`} className="min-w-0 hover:underline">
                    <span className="font-medium">{b.supplierName}</span> · {b.supplierRef}
                    <span
                      className={`block text-xs ${b.late ? "text-danger" : "text-muted-foreground"}`}
                    >
                      {b.late ? `Was due ${b.dueDate}` : `Due ${b.dueDate}`}
                    </span>
                  </Link>
                  <span className="tabular-nums">{formatMoney(b.dueCents, b.currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="grid content-start gap-3 p-5">
          <h2 className="font-semibold">By supplier</h2>
          {sum.bySupplier.length === 0 ? (
            <EmptyState compact className="p-0" title="Nothing owed." />
          ) : (
            <ul className="divide-y text-sm">
              {sum.bySupplier.map((s) => (
                <li
                  key={`${s.supplierId}:${s.currency}`}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <Link
                    href={`/payables/bills?supplier=${s.supplierId}`}
                    className="hover:underline"
                  >
                    {s.name}
                  </Link>
                  <span className="tabular-nums">{formatMoney(s.cents, s.currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
