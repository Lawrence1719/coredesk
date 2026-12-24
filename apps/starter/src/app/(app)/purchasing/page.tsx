import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  listOrders,
  listRequests,
  purchasingSummary,
  RECEIVABLE,
} from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { OrderStatus } from "@/components/purchasing"

export const metadata: Metadata = { title: "Purchasing" }

function Stat({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-xl border p-4 hover:bg-accent">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </Link>
  )
}

export default async function PurchasingPage() {
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const [summary, toOrder, toReceive, canRequest, canOrder] = await Promise.all([
    purchasingSummary(orgId),
    listRequests(orgId, { status: "approved", limit: 10 }),
    listOrders(orgId, { status: RECEIVABLE, limit: 10 }),
    can({ purchase: ["request"] }),
    can({ purchase: ["order"] }),
  ])
  return (
    <>
      <PageHeader
        title="Purchasing"
        description="What the business needs, what's on order, and what's arriving."
        actions={
          <div className="flex flex-wrap gap-2">
            {canRequest && (
              <Link
                href="/purchasing/requests/new"
                className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
              >
                Ask for something
              </Link>
            )}
            {canOrder && (
              <Link
                href="/purchasing/orders/new"
                className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-accent"
              >
                New purchase order
              </Link>
            )}
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Requests waiting for approval"
          value={summary.requestsWaiting}
          href="/purchasing/requests?status=submitted"
        />
        <Stat
          label="Approved, to order"
          value={summary.requestsToOrder}
          href="/purchasing/requests?status=approved"
        />
        <Stat
          label="Orders waiting for approval"
          value={summary.ordersWaiting}
          href="/purchasing/orders?status=pending_approval"
        />
        <Stat
          label="Approved, to send"
          value={summary.toSend}
          href="/purchasing/orders?status=approved"
        />
        <Stat label="On the way" value={summary.toReceive} href="/purchasing/orders?status=open" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="grid content-start gap-3 p-5">
          <h2 className="font-semibold">Ready to order</h2>
          {toOrder.length === 0 ? (
            <EmptyState compact className="p-0" title="No approved requests waiting." />
          ) : (
            <ul className="divide-y text-sm">
              {toOrder.map(({ r, requesterName }) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/purchasing/requests/${r.id}`} className="min-w-0 hover:underline">
                    <span className="font-medium">{r.number}</span> · {r.title}
                    <span className="block text-xs text-muted-foreground">
                      {requesterName ?? "Added automatically"}
                    </span>
                  </Link>
                  <span className="tabular-nums">
                    {formatMoney(r.estimatedTotalCents, r.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="grid content-start gap-3 p-5">
          <h2 className="font-semibold">To receive</h2>
          {toReceive.length === 0 ? (
            <EmptyState compact className="p-0" title="Nothing on the way." />
          ) : (
            <ul className="divide-y text-sm">
              {toReceive.map(({ po, supplierName }) => (
                <li key={po.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/purchasing/orders/${po.id}`} className="min-w-0 hover:underline">
                    <span className="font-medium">{po.number}</span> · {supplierName}
                    <span className="block text-xs text-muted-foreground">
                      {po.expectedOn ? `Expected ${po.expectedOn}` : "No date given"}
                    </span>
                  </Link>
                  <OrderStatus status={po.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {(summary.draftRequests > 0 || summary.draftOrders > 0) && (
        <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
          {summary.draftRequests > 0 && (
            <Link href="/purchasing/requests?status=draft" className="underline underline-offset-2">
              {summary.draftRequests} draft request{summary.draftRequests === 1 ? "" : "s"} not sent
            </Link>
          )}
          {summary.draftOrders > 0 && (
            <Link href="/purchasing/orders?status=draft" className="underline underline-offset-2">
              {summary.draftOrders} draft order{summary.draftOrders === 1 ? "" : "s"} not submitted
            </Link>
          )}
        </p>
      )}
    </>
  )
}
