import { formatMoney } from "@templates/invoicing/definitions"
import { MONEY_SOURCES, type moneyByDay, SOURCE_LABELS } from "@templates/ledger"
import { Card } from "@templates/ui/card"

type Series = Awaited<ReturnType<typeof moneyByDay>>[number]

const dayLabel = (d: string) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  )

/**
 * Money in from every module (till, invoices paid, bookings, memberships),
 * from the shared ledger. One series per currency; bars are days. Hover a bar
 * for its value; the table below is the same data as text.
 */
export function MoneyIn({ series, days }: { series: Series[]; days: number }) {
  if (!series.length)
    return (
      <Card className="grid gap-2">
        <h2 className="text-sm font-semibold">Money in</h2>
        <p className="text-sm text-muted-foreground">
          Nothing yet. Sales at the till, invoice payments, finished bookings and club sign-ups all
          show up here.
        </p>
      </Card>
    )
  return (
    <>
      {series.map((s) => {
        const total = s.days.reduce((n, d) => n + d.total, 0)
        const max = Math.max(...s.days.map((d) => d.total), 1)
        const bySource = MONEY_SOURCES.map((src) => ({
          src,
          cents: s.days.reduce((n, d) => n + d.bySource[src], 0),
        }))
        return (
          <Card key={s.currency} className="grid gap-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Money in, last {days} days</h2>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                  {formatMoney(total, s.currency)}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">From every module, in one ledger</p>
            </div>
            <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div>
                <div
                  className="flex h-40 items-end gap-[2px] border-b border-chart-grid"
                  role="img"
                  aria-label={`Money in per day, ${s.currency}`}
                >
                  {s.days.map((d) => (
                    <div
                      key={d.day}
                      className="group relative flex h-full flex-1 items-end"
                      title={`${dayLabel(d.day)}: ${formatMoney(d.total, s.currency)}`}
                    >
                      <div
                        className="w-full rounded-t-[4px] bg-chart-1/70 transition-colors group-hover:bg-chart-1"
                        style={{
                          height: `${Math.max(0, (d.total / max) * 100)}%`,
                          minHeight: d.total > 0 ? 2 : 0,
                        }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                  <span>{dayLabel(s.days[0]?.day ?? "")}</span>
                  <span>Today</span>
                </div>
              </div>
              <table className="w-full self-start text-sm">
                <caption className="sr-only">Money in by source</caption>
                <tbody className="divide-y">
                  {bySource.map(({ src, cents }) => (
                    <tr key={src}>
                      <th scope="row" className="py-2 text-left font-normal text-muted-foreground">
                        {SOURCE_LABELS[src]}
                      </th>
                      <td className="py-2 text-right tabular-nums">
                        {formatMoney(cents, s.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      })}
    </>
  )
}
