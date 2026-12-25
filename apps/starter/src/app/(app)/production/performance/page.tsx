import { can } from "@templates/auth/guards"
import {
  formatMoney,
  formatQuantity,
  productionAttendance,
  productionReport,
  reportOptions,
  STATUS_LABELS,
} from "@templates/production"
import { PageHeader } from "@templates/ui/card"
import { DateRangePicker } from "@templates/ui/date-picker"
import { Select } from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import Link from "next/link"
import { redirect } from "next/navigation"
import { z } from "zod"
import { TimeReview } from "@/components/shop-floor"
import { deskAccess } from "@/lib/desk-access"

export const metadata = { title: "Production performance" }
const path = "/production/performance"
const unavailable = "Not available"
const pct = (v: number | null) =>
  v === null ? unavailable : v.toLocaleString("en", { maximumFractionDigits: 1 }) + "%"
const minutes = (s: number) => (s / 60).toLocaleString("en", { maximumFractionDigits: 2 }) + " min"
type Report = Awaited<ReturnType<typeof productionReport>>[number]
const link = "font-medium underline underline-offset-4"
function Figures({ data }: { data: [string, string][] }) {
  return (
    <dl className="divide-y text-sm tabular-nums">
      {data.map(([name, value]) => (
        <div className="flex flex-wrap justify-between gap-x-3 py-2" key={name}>
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Statement({ row: r }: { row: Report }) {
  const c = r.cost
  if (!c) return null
  const money = (n: number | null) => (n === null ? unavailable : formatMoney(n, r.currency))
  return (
    <section className="grid gap-3 border-t pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Cost statement · {r.currency}</h3>
        {c.difference !== 0 ? (
          <strong role="alert" className="text-sm text-danger">
            Unbalanced by {money(c.difference)}. Check postings.
          </strong>
        ) : (
          <span className="text-sm text-muted-foreground">Balanced · {money(c.total)}</span>
        )}
      </div>
      <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
        <div>
          <h4 className="text-sm font-medium">Costs incurred</h4>
          <Figures
            data={[
              ["Materials net of returns", money(c.materials)],
              ["Labor", money(c.labour)],
              ["Overhead", money(c.overhead)],
              ["Total cost", money(c.total)],
            ]}
          />
          {c.rework > 0 && (
            <p className="text-xs text-muted-foreground">
              Labor includes {money(c.rework)} for repairs.
            </p>
          )}
        </div>
        <div>
          <h4 className="text-sm font-medium">Where the cost went</h4>
          <Figures
            data={[
              ["Accepted into stock", money(c.accepted)],
              ["Recognized loss", money(c.loss)],
              ["Work in progress", money(c.wip)],
              ["Total accounted for", money(c.accepted + c.loss + c.wip)],
            ]}
          />
        </div>
      </div>
      <div>
        <h4 className="text-sm font-medium">Plan versus actual</h4>
        <Figures
          data={[
            ["Estimate at release", money(c.estimate)],
            ["Estimate for accepted units", money(c.scaled)],
            ["Volume change", money(c.volume)],
            ["Cost variance", money(c.variance)],
          ]}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Cost variance excludes unfinished work. A positive amount means accepted output and losses
          cost more than planned for the units received.
        </p>
      </div>
    </section>
  )
}

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const d = await deskAccess()
  if (!d.allowed.includes(path)) redirect("/dashboard")
  const q = await searchParams
  const field = (name: string, schema: z.ZodString | z.ZodUUID | z.ZodISODate) =>
    schema.safeParse(q[name]).data
  const f = {
    from: field("from", z.iso.date()),
    to: field("to", z.iso.date()),
    order: field("order", z.uuid()),
    site: field("site", z.uuid()),
    product: field("product", z.uuid()),
    currency: field("currency", z.string().regex(/^[A-Z]{3}$/)),
  }
  const [options, rows] = await Promise.all([reportOptions(d), productionReport(d, f)])
  const attendance =
    f.order && rows.length && d.features.modules.hr && (await can({ hr: ["read"] }))
      ? await productionAttendance(d, f.order)
      : []
  const choices = (
    name: "order" | "site" | "product" | "currency",
    label: string,
    values: Map<string, string>,
  ) => (
    <Select
      key={name + (f[name] ?? "")}
      name={name}
      aria-label={label}
      defaultValue={f[name] ?? ""}
      className="w-full min-w-0"
    >
      <option value="">{label}</option>
      {Array.from(values, ([id, title]) => (
        <option key={id} value={id}>
          {title}
        </option>
      ))}
    </Select>
  )
  return (
    <>
      <PageHeader
        title="Production performance"
        description="Filter by release date (UTC). Results include all activity since release, even after the selected dates."
      />
      <form className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <DateRangePicker
          key={f.from + ":" + f.to}
          aria-label="Release dates"
          defaultValue={{ from: f.from ?? "", to: f.to ?? "" }}
          className="w-full"
        />
        {choices("site", "All locations", new Map(options.map((r) => [r.siteId, r.site])))}
        {choices("product", "All products", new Map(options.map((r) => [r.productId, r.product])))}
        {choices(
          "order",
          "All work orders",
          new Map(options.map((r) => [r.id, r.number + " · " + r.product])),
        )}
        {choices(
          "currency",
          "All currencies",
          new Map(options.map((r) => [r.currency, r.currency])),
        )}
        <div className="flex items-center gap-4 text-sm">
          <button
            type="submit"
            className="h-9 rounded-md bg-primary px-4 font-medium text-primary-foreground"
          >
            Filter
          </button>
          <Link href={path} className={link}>
            Reset
          </Link>
        </div>
      </form>
      {rows.length === 0 ? (
        <EmptyState
          title="No matching releases"
          description="Check your filters or release an order at a location you can access."
        />
      ) : (
        <div className="min-w-0 divide-y rounded-xl border">
          {rows.map((r) => {
            const e = r.effort
            const qty = (n: number) => formatQuantity(n, r.unit)
            return (
              <article key={r.id} className="grid min-w-0 gap-5 p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 break-words">
                    <h2 className="font-semibold">
                      <Link className={link} href={"/production/work-orders/" + r.id}>
                        {r.number}
                      </Link>{" "}
                      · {r.product}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {r.site} · Released {r.released} ·{" "}
                      {STATUS_LABELS[r.status as keyof typeof STATUS_LABELS]}
                    </p>
                  </div>
                  {!f.order && (
                    <Link href={path + "?order=" + r.id} className={link + " text-sm"}>
                      View details
                    </Link>
                  )}
                </div>
                <div className="grid gap-x-8 md:grid-cols-2">
                  <Figures
                    data={[
                      ["Accepted", qty(r.accepted) + " of " + qty(r.target)],
                      ["On hold", qty(r.held)],
                      ["Scrap", qty(r.scrap)],
                      ["Sent for rework", qty(r.rework)],
                    ]}
                  />
                  <Figures
                    data={[
                      ["First-pass yield", pct(r.yieldPercent)],
                      ["Efficiency", pct(r.efficiency)],
                      ["Machine utilization", pct(r.utilization)],
                      [
                        "Stopped card time",
                        r.activeSeconds === null ? unavailable : minutes(r.activeSeconds),
                      ],
                    ]}
                  />
                </div>
                {e && (
                  <div className="grid justify-items-start gap-2 border-t pt-4 text-sm">
                    <h3 className="font-medium">
                      Card time · {qty(e.qty)} · {e.minutes} min
                    </h3>
                    <p>
                      {e.status === "pending"
                        ? "Awaiting an independent decision in Approvals."
                        : e.status === "approved"
                          ? "Approved. Report exactly this batch without manual minutes."
                          : e.status === "rejected"
                            ? "Review declined. Check the decision before requesting again."
                            : "Optional review replaces recipe or manual time for this batch."}
                    </p>
                    {e.segments && (
                      <details className="w-full">
                        <summary className="cursor-pointer">Review timer entries (UTC)</summary>
                        <ul className="mt-2 divide-y">
                          {e.segments.map((s) => (
                            <li key={s.id} className="py-2">
                              {s.operation} · {s.name ?? "Former operator"}
                              <span className="block text-muted-foreground tabular-nums">
                                {s.started} → {s.stopped}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {e.dispatch && e.status !== "pending" && e.status !== "approved" && (
                      <TimeReview org={d.orgId} id={r.id} version={e.version} />
                    )}
                    {e.status === "pending" && d.allowed.includes("/approvals") && (
                      <Link href="/approvals" className={link}>
                        Open Approvals
                      </Link>
                    )}
                  </div>
                )}
                {r.approvedMinutes !== null && (
                  <p className="text-sm">Approved time posted: {r.approvedMinutes} min</p>
                )}
                {f.order ? (
                  <>
                    <Statement row={r} />
                    {attendance.length > 0 && (
                      <section className="grid gap-3 border-t pt-5">
                        <h3 className="font-semibold">Attendance comparison</h3>
                        <p className="text-sm text-muted-foreground">
                          Closed shifts only. This comparison does not change attendance or payroll.
                        </p>
                        {attendance.map((a, i) => (
                          <div key={a.name + String(i)}>
                            <h4 className="text-sm font-semibold">{a.name}</h4>
                            <Figures
                              data={[
                                ["Active", minutes(a.activeSeconds)],
                                [
                                  "Approved and posted",
                                  a.approvedSeconds === null
                                    ? unavailable
                                    : minutes(a.approvedSeconds),
                                ],
                                [
                                  "Approved outside attendance",
                                  a.approvedSeconds === null || a.approvedCoveredSeconds === null
                                    ? unavailable
                                    : minutes(
                                        Math.max(0, a.approvedSeconds - a.approvedCoveredSeconds),
                                      ),
                                ],
                                [
                                  "During attendance",
                                  a.coveredSeconds === null
                                    ? unavailable
                                    : minutes(a.coveredSeconds),
                                ],
                                [
                                  "Outside attendance",
                                  a.coveredSeconds === null
                                    ? unavailable
                                    : minutes(Math.max(0, a.activeSeconds - a.coveredSeconds)),
                                ],
                              ]}
                            />
                          </div>
                        ))}
                      </section>
                    )}
                  </>
                ) : (
                  r.cost && (
                    <p className="text-sm tabular-nums">
                      Total cost {formatMoney(r.cost.total, r.currency)} · {r.currency}{" "}
                      {r.cost.difference !== 0 && (
                        <strong className="text-danger">Check balance</strong>
                      )}
                    </p>
                  )
                )}
              </article>
            )
          })}
        </div>
      )}
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">
          How to read this report
        </summary>
        <p className="mt-3 max-w-prose">
          First-pass yield counts units that passed on the first inspection. Efficiency compares the
          recipe time earned by accepted units with stopped card time. Utilization counts stopped
          timer time within elapsed machine bookings. Missing inputs or a zero denominator show as
          “Not available”.
        </p>
      </details>
    </>
  )
}
