import { can, requirePermission } from "@templates/auth/guards"
import {
  formatQuantity,
  listWorkOrders,
  materialsPlan,
  OPEN,
  productionSummary,
} from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { WorkOrderStatusBadge } from "@/components/production"

export const metadata: Metadata = { title: "Production" }

function Stat({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-xl border p-4 hover:bg-accent">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </Link>
  )
}

export default async function ProductionPage() {
  const { orgId, user } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const [sum, open, plan, canWrite] = await Promise.all([
    productionSummary(orgId, user),
    listWorkOrders(orgId, { user, status: OPEN, limit: 12 }),
    materialsPlan(orgId, { user }),
    can({ production: ["write"] }),
  ])
  const short = plan.filter((p) => p.shortageMilli > 0)
  return (
    <>
      <PageHeader
        title="Production"
        description="What's being made, what it needs, and what it costs."
        actions={
          canWrite ? (
            <Link
              href="/production/work-orders/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              New work order
            </Link>
          ) : null
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Drafts to release"
          value={sum.draft}
          href="/production/work-orders?status=draft"
        />
        <Stat
          label="Released"
          value={sum.released}
          href="/production/work-orders?status=released"
        />
        <Stat
          label="In progress"
          value={sum.inProgress}
          href="/production/work-orders?status=in_progress"
        />
        <Stat label="Materials short" value={short.length} href="/production/planning" />
      </div>
      <Card className="grid gap-3 p-5">
        <h2 className="font-semibold">Open work orders</h2>
        {open.length === 0 ? (
          <EmptyState compact className="p-0" title="Nothing being made." />
        ) : (
          <ul className="divide-y text-sm">
            {open.map(({ wo, productName, unit, orderNumber }) => (
              <li key={wo.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/production/work-orders/${wo.id}`} className="min-w-0 hover:underline">
                  <span className="font-medium">{wo.number}</span> · {productName}
                  <span className="block text-xs text-muted-foreground">
                    {formatQuantity(wo.producedMilli, unit)} of{" "}
                    {formatQuantity(wo.quantityMilli, unit)} made
                    {wo.dueOn && ` · due ${wo.dueOn}`}
                    {orderNumber && ` · for ${orderNumber}`}
                  </span>
                </Link>
                <WorkOrderStatusBadge status={wo.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
