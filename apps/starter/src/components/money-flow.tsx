import { formatMoney } from "@templates/core"
import {
  MONEY_IN_SOURCES,
  MONEY_OUT_SOURCES,
  type moneyFlow,
  SOURCE_LABELS,
} from "@templates/ledger"
import { Card } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"

type Series = Awaited<ReturnType<typeof moneyFlow>>[number]

const dayLabel = (d: string) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  )

function Figure({
  label,
  cents,
  currency,
  swatch,
}: {
  label: string
  cents: number
  currency: string
  swatch?: string
}) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {swatch && <span className={`size-2 rounded-[2px] ${swatch}`} aria-hidden />}
        {label}
      </p>
      <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">
        {formatMoney(cents, currency)}
      </p>
    </div>
  )
}

/**
 * Money in and out from permitted modules, from the shared ledger: in above the
 * line, out below it, net on top. One card per currency. Hover a day for its
 * values; the table is the same data as text.
 */
export function MoneyFlow({
  series,
  days,
  timeZone,
}: {
  series: Series[]
  days: number
  timeZone?: string
}) {
  if (!series.length)
    return (
      <Card className="grid gap-2">
        <h2 className="text-sm font-semibold">Money in and out</h2>
        <EmptyState
          compact
          className="px-0 pb-0"
          title="No activity in this period."
          description="No money was posted from the modules you can view. Unpaid balances are separate."
        />
      </Card>
    )
  return (
    <>
      {series.map((s) => {
        // A refund can exceed sales on a given day. Show the reversal on
        // the opposite side of zero rather than clipping the negative value.
        const bars = s.days.map((d) => ({
          ...d,
          above: Math.max(0, d.inCents) + Math.max(0, -d.outCents),
          below: Math.max(0, d.outCents) + Math.max(0, -d.inCents),
        }))
        const maxIn = Math.max(...bars.map((d) => d.above), 0)
        const maxOut = Math.max(...bars.map((d) => d.below), 0)
        const height = (cents: number) => `${(11 * cents) / Math.max(1, maxIn + maxOut)}rem`
        const rows = [...MONEY_IN_SOURCES, ...MONEY_OUT_SOURCES]
          .map((src) => ({ src, cents: s.days.reduce((n, d) => n + d.bySource[src], 0) }))
          .filter((r) => r.cents !== 0)
        return (
          <Card key={s.currency} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <h2 className="w-full text-sm font-semibold">
                Cash flow · {s.currency} · Last {days} days
              </h2>
              <div className="flex flex-wrap gap-x-8 gap-y-3">
                <Figure
                  label="In"
                  cents={s.totals.inCents}
                  currency={s.currency}
                  swatch="bg-chart-1"
                />
                <Figure
                  label="Out"
                  cents={s.totals.outCents}
                  currency={s.currency}
                  swatch="bg-chart-2"
                />
                <Figure label="Net" cents={s.totals.netCents} currency={s.currency} />
              </div>
              <p className="text-xs text-muted-foreground">
                {timeZone ? `Posting dates · ${timeZone}` : "From modules you can view"}
              </p>
            </div>
            <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(14rem,1fr)]">
              <div>
                <div
                  className="flex h-44 gap-px sm:gap-0.5"
                  role="img"
                  aria-label={`Daily cash flow in ${s.currency}. Receipts above the line, spending below. Reversals appear on the opposite side.`}
                >
                  {bars.map((d) => (
                    <div
                      key={d.day}
                      className="group grid min-w-0 flex-1"
                      style={{ gridTemplateRows: `${height(maxIn)} 1px ${height(maxOut)}` }}
                      title={`${dayLabel(d.day)}: in ${formatMoney(d.inCents, s.currency)}, out ${formatMoney(d.outCents, s.currency)}, net ${formatMoney(d.netCents, s.currency)}`}
                    >
                      <div className="flex flex-col justify-end">
                        {d.outCents < 0 && (
                          <div
                            className="min-h-0.5 bg-chart-2/75"
                            style={{ height: height(-d.outCents) }}
                          />
                        )}
                        {d.inCents > 0 && (
                          <div
                            className="min-h-0.5 rounded-t-sm bg-chart-1/75 group-hover:bg-chart-1"
                            style={{ height: height(d.inCents) }}
                          />
                        )}
                      </div>
                      <div className="bg-chart-grid" />
                      <div className="flex flex-col">
                        {d.outCents > 0 && (
                          <div
                            className="min-h-0.5 rounded-b-sm bg-chart-2/75 group-hover:bg-chart-2"
                            style={{ height: height(d.outCents) }}
                          />
                        )}
                        {d.inCents < 0 && (
                          <div
                            className="min-h-0.5 bg-chart-1/75"
                            style={{ height: height(-d.inCents) }}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                  <span>{dayLabel(s.days[0]?.day ?? "")}</span>
                  <span>Today</span>
                </div>
              </div>
              <table className="w-full self-start text-sm">
                <caption className="sr-only">Money in and out by source</caption>
                <tbody className="divide-y">
                  {rows.map(({ src, cents }) => (
                    <tr key={src}>
                      <th scope="row" className="py-2 text-left font-normal text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`size-2 rounded-[2px] ${(MONEY_OUT_SOURCES as readonly string[]).includes(src) ? "bg-chart-2" : "bg-chart-1"}`}
                            aria-hidden
                          />
                          {SOURCE_LABELS[src]}
                        </span>
                      </th>
                      <td className="py-2 text-right tabular-nums">
                        {formatMoney(cents, s.currency)}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="py-2 text-left font-medium">
                      Net
                    </th>
                    <td className="py-2 text-right font-medium tabular-nums">
                      {formatMoney(s.totals.netCents, s.currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <details className="min-w-0 border-t pt-3 text-sm">
              <summary className="cursor-pointer font-medium">Daily amounts</summary>
              <p className="mt-2 text-xs text-muted-foreground">
                Receipts and spending include refunds and corrections. Source amounts are signed.
                Net is money in minus money out.
              </p>
              <div className="mt-3 max-h-72 overflow-auto">
                <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
                  <caption className="sr-only">Daily cash flow · {s.currency}</caption>
                  <thead className="sticky top-0 bg-background">
                    <tr>
                      <th scope="col" className="py-2 text-left">
                        Date
                      </th>
                      {["In", "Out", "Net"].map((label) => (
                        <th scope="col" key={label} className="pl-3">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {s.days.map((d) => (
                      <tr key={d.day}>
                        <th scope="row" className="py-2 text-left font-normal">
                          {dayLabel(d.day)}
                        </th>
                        <td className="pl-3">{formatMoney(d.inCents, s.currency)}</td>
                        <td className="pl-3">{formatMoney(d.outCents, s.currency)}</td>
                        <td className="pl-3 font-medium">{formatMoney(d.netCents, s.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </Card>
        )
      })}
    </>
  )
}
