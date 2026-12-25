import { AuthError } from "@templates/auth/guards"
import { formatMoney } from "@templates/core"
import { RangePicker } from "@templates/reports/widgets"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { ExportMenu } from "@templates/ui/export-menu"
import { EmptyState } from "@templates/ui/states"
import { ArrowUpRight, ChevronRight, Plus, Settings2, Stamp } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { type Section, type Workspace, workspaces } from "@/config/workspace-overview"
import { loadOverview } from "@/lib/workspace-overview"
import { DeskReports } from "./desk-reports"
import { MoneyFlow } from "./money-flow"
import { PosPerformance } from "./pos-performance"
import { WorkspaceEditor } from "./workspace-editor"

const actionLabels: Record<string, string> = {
  "/pos/setup": "Register setup",
  "/inventory/new": "New product",
  "/hr/me": "My time & leave",
  "/hr/employees/new": "New employee",
  "/orders/new": "New order",
  "/customers/new": "New customer",
  "/purchasing/requests/new": "New request",
  "/invoices/new": "New invoice",
  "/payables/bills/new": "New bill",
  "/expenses": "Expenses",
}
type Data = Awaited<ReturnType<typeof loadOverview>>

function RecordList({ title, list }: { title: string; list: NonNullable<Data["work"]> }) {
  return (
    <section className="min-w-0 rounded-xl border">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        {list.href && (
          <Link
            href={list.href}
            aria-label={"View all: " + title}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            View all
            <ChevronRight aria-hidden className="size-4" />
          </Link>
        )}
      </div>
      {list.rows.length ? (
        <ul className="divide-y">
          {list.rows.map((row) => {
            const content = (
              <>
                <div className="min-w-0">
                  <p className="truncate font-medium">{row.title}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.detail}</p>
                </div>
                <span
                  className={cn(
                    "max-w-[52%] text-right text-sm tabular-nums [overflow-wrap:anywhere]",
                    row.href?.startsWith("/pos/till/") &&
                      "font-medium text-[#204fae] dark:text-blue-300",
                  )}
                >
                  {row.value}
                </span>
              </>
            )
            const style = "flex items-center justify-between gap-3 px-4 py-3 text-sm"
            return (
              <li key={row.id}>
                {row.href ? (
                  <Link href={row.href} className={cn(style, "hover:bg-accent")}>
                    {content}
                  </Link>
                ) : (
                  <div className={style}>{content}</div>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <EmptyState compact title={list.empty} />
      )}
    </section>
  )
}

function ReviewStrip({ title, counts }: { title: string; counts: NonNullable<Data["approvals"]> }) {
  const reviewHref = counts.href
  const links = [
    { count: counts.review, label: "to review", href: reviewHref ?? "/approvals#review" },
    { count: counts.execution, label: "to complete", href: "/approvals#complete" },
    { count: counts.ready, label: "of yours to complete", href: "/approvals#mine" },
  ].filter((l) => l.count)
  return (
    <section className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-muted/50 px-4 py-3 text-sm">
      <h2 className="flex items-center gap-2 font-medium">
        <Stamp aria-hidden className="size-4" />
        {title}
      </h2>
      {links.length ? (
        links.map((l) => (
          <Link key={l.href} href={l.href} className="font-medium underline underline-offset-4">
            {l.count} {l.label}
          </Link>
        ))
      ) : (
        <span className="text-muted-foreground">Nothing needs your attention.</span>
      )}
      <Link
        href={reviewHref ?? "/approvals"}
        className="ml-auto inline-flex items-center gap-1 font-medium hover:underline"
      >
        {reviewHref ? "Leave requests" : "Inbox"}
        <ArrowUpRight aria-hidden className="size-4" />
      </Link>
    </section>
  )
}

export async function WorkspaceOverview({
  workspace,
  period,
}: {
  workspace: Workspace
  period: unknown
}) {
  const data = await loadOverview(workspace, period).catch((error) => {
    if (error instanceof AuthError) notFound()
    throw error
  })
  const { layout, memberId, summary, work, recent, approvals, metrics, range, action } = data
  const labels = workspaces[workspace]
  const widgets: Record<Section, React.ReactNode> = {
    summary: summary && (
      <section
        aria-label={labels.summary}
        className="grid divide-y overflow-hidden rounded-xl border sm:grid-flow-col sm:auto-cols-fr sm:divide-x sm:divide-y-0"
      >
        {summary.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-accent focus-visible:-outline-offset-2 sm:block sm:p-5"
          >
            <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              {stat.label}
              {stat.balances ? ` · ${stat.value}` : ""}
              <ArrowUpRight aria-hidden className="size-4" />
            </span>
            {stat.balances ? (
              <span className="grid min-w-0 gap-2 text-right tabular-nums [overflow-wrap:anywhere] sm:mt-2 sm:text-left">
                {stat.balances.length ? (
                  stat.balances.map((b) => (
                    <span key={b.currency} className="grid gap-1">
                      <span className="text-xl font-semibold tracking-tight">
                        {formatMoney(b.cents, b.currency)}{" "}
                        <span className="text-xs font-medium text-muted-foreground">
                          {b.currency}
                        </span>
                      </span>
                      {b.overdueCents > 0 && (
                        <span className="text-sm text-danger">
                          {formatMoney(b.overdueCents, b.currency)} overdue
                        </span>
                      )}
                    </span>
                  ))
                ) : (
                  <span className="text-sm text-muted-foreground">None outstanding</span>
                )}
              </span>
            ) : (
              <span className="block text-xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:mt-2 sm:text-2xl">
                {stat.value}
              </span>
            )}
          </Link>
        ))}
      </section>
    ),
    work: work && <RecordList title={labels.work} list={work} />,
    recent: recent && <RecordList title={labels.recent} list={recent} />,
    approvals: approvals && <ReviewStrip title={labels.approvals} counts={approvals} />,
    trends: metrics && (
      <section className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{labels.trends}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {!!data.cash?.series.length && (
              <ExportMenu
                href={`/finance/overview/export?range=${range.preset}`}
                label="Export cash flow"
              />
            )}
            <RangePicker
              basePath={"/" + workspace + "/overview"}
              value={range.preset}
              defaultPreset={layout.range}
            />
          </div>
        </div>
        {data.cash && (
          <MoneyFlow series={data.cash.series} days={range.days} timeZone={data.cash.timeZone} />
        )}
        {workspace === "finance" && <PosPerformance range={range} />}
        {workspace === "finance" && (
          <h3 className="mt-2 text-sm font-semibold">
            Records created <span className="font-normal text-muted-foreground">· UTC days</span>
          </h3>
        )}
        <DeskReports metrics={metrics} />
      </section>
    ),
  }
  const visible = layout.order.filter((id) => !layout.hidden.includes(id))
  const pair =
    visible.includes("work") &&
    visible.includes("recent") &&
    Math.abs(visible.indexOf("work") - visible.indexOf("recent")) === 1
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={labels.title}
        description={labels.description}
        actions={
          <div className="flex flex-wrap gap-2">
            <WorkspaceEditor workspace={workspace} memberId={memberId} layout={layout} />
            {action && (
              <Link
                href={action}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 [&_svg]:size-4"
              >
                {workspace === "pos" ? (
                  <Settings2 />
                ) : action.endsWith("/new") ? (
                  <Plus />
                ) : (
                  <ArrowUpRight />
                )}
                {actionLabels[action]}
              </Link>
            )}
          </div>
        }
      />
      <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-5 lg:grid-cols-2">
        {visible.map((id) => (
          <div
            key={id}
            className={cn(
              "min-w-0",
              (!pair || (id !== "work" && id !== "recent")) && "lg:col-span-2",
            )}
          >
            {widgets[id]}
          </div>
        ))}
      </div>
    </div>
  )
}
