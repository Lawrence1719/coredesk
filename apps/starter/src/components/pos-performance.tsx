import { formatMoney } from "@templates/core"
import type { DateRange } from "@templates/reports"
import { ExportMenu } from "@templates/ui/export-menu"
import Link from "next/link"
import { Suspense } from "react"
import { deskAccess } from "@/lib/desk-access"
import { posPerformance } from "@/lib/pos-performance"

export async function PosPerformance({ range }: { range: DateRange }) {
  const { features } = await deskAccess()
  if (!features.modules.pos || !features.automation.posJournal) return null
  return (
    <Suspense
      fallback={
        <p role="status" className="text-sm text-muted-foreground">
          Loading POS performance…
        </p>
      }
    >
      <Figures range={range} />
    </Suspense>
  )
}

async function Figures({ range }: { range: DateRange }) {
  const report = await posPerformance(range)
  if (!report) return null
  return (
    <section aria-label="POS performance" className="min-w-0 rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 className="font-semibold">POS performance</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Last {range.days} days · {report.timeZone} · Recording since {report.started}
          </p>
        </div>
        {report.totals.length > 0 && (
          <ExportMenu
            href={`/dashboard/pos-performance/export?range=${range.preset}`}
            label="Export POS"
          />
        )}
      </div>
      {!report.totals.length && (
        <p className="p-5 text-sm text-muted-foreground">
          No POS sales or refunds in this period. Earlier receipts aren’t backfilled.
        </p>
      )}
      {report.totals.map((row) => (
        <div key={row.currency} className="space-y-3 border-b p-5 last:border-0">
          <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                ["Net sales", row.netSales],
                ["Tracked goods sales", row.trackedSales],
                ["Known cost of goods sold", row.knownCost],
                ["Tracked gross profit", row.grossProfit],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
                  {value === null ? "—" : formatMoney(value, row.currency)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            {row.currency} · Posted sales exclude tax ({formatMoney(row.tax, row.currency)}). Profit
            uses checkout costs for tracked goods only.
          </p>
          {row.review && (
            <p className="text-sm text-amber-800 dark:text-amber-300">
              Incomplete totals.{" "}
              {row.missing > 0 &&
                `Missing cost on ${row.missing} ${row.missing === 1 ? "line" : "lines"}. `}
              {row.skipped > 0 &&
                `${row.skipped} unposted ${row.skipped === 1 ? "transaction" : "transactions"}. `}
              <Link
                className="font-medium underline underline-offset-2"
                href={`/pos/sales/${row.review}`}
              >
                Review receipt
              </Link>
            </p>
          )}
        </div>
      ))}
    </section>
  )
}
