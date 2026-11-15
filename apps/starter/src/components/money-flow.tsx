import { formatMoney } from "@templates/invoicing/definitions"
import {
  MONEY_IN_SOURCES,
  MONEY_OUT_SOURCES,
  type moneyFlow,
  SOURCE_LABELS,
} from "@templates/ledger"
import { Card } from "@templates/ui/card"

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
 * Money in and out from every module, from the shared ledger: in above the
 * line, out below it, net on top. One card per currency. Hover a day for its
 * values; the table is the same data as text.
 */
export function MoneyFlow({ series, days }: { series: Series[]; days: number }) {
  if (!series.length)
    return (
      <Card className="grid gap-2">
        <h2 className="text-sm font-semibold">Money in and out</h2>
        <p className="text-sm text-muted-foreground">
          Nothing yet. Sales at the till, invoice payments, finished bookings and club sign-ups come
          in here; approved expenses go out.
        </p>
      </Card>
    )
  return (
    <>
      {series.map((s) => {
        // One scale for both sides: each side's height is its share of the biggest day.
        const maxIn = Math.max(...s.days.map((d) => d.inCents), 0)
        const maxOut = Math.max(...s.days.map((d) => d.outCents), 0)
        const hasOut = maxOut > 0
        const total = 11
        const top = hasOut ? (total * Math.max(maxIn, 1)) / (Math.max(maxIn, 1) + maxOut) : total
        const bottom = total - top
        const rows = [
          ...MONEY_IN_SOURCES.map((src) => ({
            src,
            cents: s.days.reduce((n, d) => n + d.bySource[src], 0),
          })),
          ...MONEY_OUT_SOURCES.map((src) => ({
            src,
            cents: -s.days.reduce((n, d) => n + d.bySource[src], 0),
          })),
        ].filter((r) => r.cents !== 0)
        return (
          <Card key={s.currency} className="grid gap-5">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <h2 className="w-full text-sm font-semibold">Money in and out, last {days} days</h2>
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
              <p className="text-xs text-muted-foreground">From every module, in one ledger</p>
            </div>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div>
                <div
                  className="grid gap-0"
                  role="img"
                  aria-label={`Money in and out per day, ${s.currency}`}
                  style={{
                    gridTemplateRows: hasOut ? `${top}rem 1px ${bottom}rem` : `${total}rem 1px`,
                  }}
                >
                  <div className="flex items-end gap-[2px]">
                    {s.days.map((d) => (
                      <div
                        key={d.day}
                        className="group flex h-full flex-1 items-end"
                        title={`${dayLabel(d.day)}: in ${formatMoney(d.inCents, s.currency)}, out ${formatMoney(d.outCents, s.currency)}, net ${formatMoney(d.netCents, s.currency)}`}
                      >
                        <div
                          className="w-full rounded-t-[4px] bg-chart-1/75 transition-colors group-hover:bg-chart-1"
                          style={{
                            height: `${(Math.max(0, d.inCents) / Math.max(maxIn, 1)) * 100}%`,
                            minHeight: d.inCents > 0 ? 2 : 0,
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="bg-chart-grid" />
                  {hasOut && (
                    <div className="flex items-start gap-[2px]">
                      {s.days.map((d) => (
                        <div
                          key={d.day}
                          className="group flex h-full flex-1 items-start"
                          title={`${dayLabel(d.day)}: out ${formatMoney(d.outCents, s.currency)}`}
                        >
                          <div
                            className="w-full rounded-b-[4px] bg-chart-2/75 transition-colors group-hover:bg-chart-2"
                            style={{
                              height: `${(Math.max(0, d.outCents) / maxOut) * 100}%`,
                              minHeight: d.outCents > 0 ? 2 : 0,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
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
                        {(MONEY_OUT_SOURCES as readonly string[]).includes(src) ? "−" : ""}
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
          </Card>
        )
      })}
    </>
  )
}
