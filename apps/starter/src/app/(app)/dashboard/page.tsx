import { parseRange } from "@templates/reports"
import { ActivityFeed, BarList, RangePicker } from "@templates/reports/widgets"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { ExportMenu } from "@templates/ui/export-menu"
import { EmptyState } from "@templates/ui/states"
import { ArrowUpRight, ChevronRight, CircleCheck } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { DeskReports } from "@/components/desk-reports"
import { MoneyFlow } from "@/components/money-flow"
import { PosPerformance } from "@/components/pos-performance"
import { loadDashboard } from "@/lib/dashboard"

export const metadata: Metadata = { title: "Dashboard" }

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const range = parseRange((await searchParams).range)
  const { name, scoped, alerts, shortcuts, metrics, money, breakdowns, recent } =
    await loadDashboard(range)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      <PageHeader
        title={"Welcome back, " + name.trim().split(/\s+/)[0]}
        description={scoped ? "Only your assigned sites are included." : undefined}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section aria-labelledby="attention">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="attention" className="font-semibold">
              Needs attention
            </h2>
            <Link
              href="/my-work"
              className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300"
            >
              My Work <ChevronRight aria-hidden className="size-4" />
            </Link>
          </div>
          {alerts.length ? (
            <ul className="divide-y overflow-hidden rounded-xl border">
              {alerts.map(({ href, title, count, icon: Icon }) => (
                <li key={title}>
                  <Link
                    href={href}
                    className="flex min-h-14 items-center gap-3 px-4 py-3 text-sm hover:bg-accent"
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span>{title}</span>
                    <span className="ml-auto font-semibold tabular-nums">{count}</span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              className="rounded-xl border"
              icon={<CircleCheck className="text-success" />}
              title="No alerts right now."
              actions={
                <Link href="/approvals" className="underline underline-offset-4">
                  View your requests
                </Link>
              }
            />
          )}
        </section>
        <section aria-labelledby="shortcuts">
          <h2 id="shortcuts" className="mb-3 font-semibold">
            Shortcuts
          </h2>
          <ul className="grid gap-1">
            {shortcuts.map(({ href, title, icon: Icon }, i) => (
              <li key={href}>
                <Link
                  href={href}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent",
                    i === 0 && "bg-primary text-primary-foreground hover:bg-primary/90",
                  )}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  <span className="break-words [overflow-wrap:anywhere]">{title}</span>
                  <ArrowUpRight aria-hidden className="ml-auto size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {metrics.length === 0 && !alerts.length && (
        <EmptyState
          className="border-t"
          title="No reports are available for your current access."
          description="If you expected a workspace here, ask your organization owner to check your role and assignments."
        />
      )}
      {metrics.length > 0 && (
        <section aria-labelledby="reports" className="grid min-w-0 gap-4 border-t pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="reports" className="font-semibold">
                Performance
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Last {range.days} days vs. the previous {range.days} days
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <RangePicker value={range.preset} basePath="/dashboard" />
              <ExportMenu href={"/dashboard/export?range=" + range.preset} />
            </div>
          </div>
          <DeskReports metrics={metrics} />
        </section>
      )}
      {money && money.length > 0 && <MoneyFlow series={money} days={range.days} />}
      <PosPerformance range={range} />
      {breakdowns.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          {breakdowns.map((b) => (
            <BarList key={b.id} title={b.label} rows={b.rows} empty="No activity in this period." />
          ))}
          <ActivityFeed items={recent} moreHref="/settings/audit-log" />
        </div>
      )}
    </div>
  )
}
