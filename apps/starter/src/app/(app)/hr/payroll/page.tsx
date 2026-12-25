import { AuthError, can } from "@templates/auth/guards"
import {
  formatDays,
  formatHours,
  formatMoney,
  PAY_LABELS,
  payLabels,
  signedPayItem,
} from "@templates/hr/definitions"
import { Card, PageHeader } from "@templates/ui/card"
import { ExportMenu } from "@templates/ui/export-menu"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { HrWeek } from "@/components/hr-week"
import { PayrollAdjustments } from "@/components/payroll-adjustments"
import { PayrollQueue, PayrollStage } from "@/components/payroll-stage"
import { RecordReference } from "@/components/record-reference"
import { payrollReview } from "@/lib/payroll"

export const metadata: Metadata = { title: "Payroll" }

export default async function PayrollPage({ searchParams }: PageProps<"/hr/payroll">) {
  const sp = await searchParams
  const data = await payrollReview(
    typeof sp.week === "string" ? sp.week : undefined,
    typeof sp.overtime === "string" ? sp.overtime : undefined,
    typeof sp.frequency === "string" ? sp.frequency : undefined,
  ).catch((e) => {
    if (e instanceof AuthError) redirect("/hr")
    throw e
  })
  const { report, revision, run } = data
  const frozen = !!run && run.status !== "returned"
  const { week, people, totals, blocked, weeklyHours, workDays, overtime, multipliers } = report
  const canApprove = await can({ hr: ["approve"] })
  const attendance = "/hr/time?week=" + week
  const download = `/hr/payroll/export?week=${week}&overtime=${overtime}&frequency=${data.frequency}&revision=${revision}`
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Payroll"
        description={`Review earnings, deductions and net pay · ${report.timeZone}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={attendance}
              className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
            >
              Timesheets
            </Link>
            {people.length > 0 && <ExportMenu label="Export review" href={download} />}
          </div>
        }
      />
      <RecordReference code={run?.businessRef} />
      <HrWeek
        week={week}
        timeZone={report.timeZone}
        payroll={{ frequency: data.frequency, overtime, multipliers, locked: frozen }}
      />
      <PayrollQueue data={data} />
      {!people.length && (run || data.overlap) && <PayrollStage data={data} />}
      {!people.length ? (
        <Card className="p-0">
          <EmptyState
            title="No employees for this period."
            description="Choose another period or add a staff record with a start date and pay rate."
            actions={
              <Link href="/hr/employees/new" className="text-sm font-medium underline">
                Add employee
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="grid min-w-0 gap-4">
          <dl className="grid grid-cols-2 divide-x rounded-xl border sm:grid-cols-[2fr_2fr_1fr_1fr]">
            {(
              [
                ["Gross pay", totals],
                ["Net pay", data.netTotals],
              ] as const
            ).map(([label, amounts]) => (
              <div key={label} className="grid content-start gap-1 border-b p-4 sm:border-b-0">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="grid gap-1 text-xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
                  {amounts.length
                    ? amounts.map((t) => (
                        <span key={t.currency}>
                          {formatMoney(t.cents, t.currency)}{" "}
                          <span className="text-xs font-medium text-muted-foreground">
                            {t.currency}
                          </span>
                        </span>
                      ))
                    : "—"}
                </dd>
              </div>
            ))}
            {[
              ["Calculated", people.length - blocked],
              ["Needs review", blocked],
            ].map(([label, count]) => (
              <div key={label} className="grid content-start gap-1 p-4">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
          <PayrollStage data={data} />
          {blocked > 0 && (
            <p className="text-sm text-muted-foreground">
              Totals exclude employees marked for review.
            </p>
          )}
          <Card className="min-w-0 overflow-hidden p-0">
            <div className="hidden gap-4 border-b bg-muted/50 px-4 py-3 text-xs font-medium text-muted-foreground lg:grid lg:grid-cols-[minmax(0,1.5fr)_1fr_1fr_minmax(0,1.2fr)]">
              <span>Employee &amp; rate</span>
              <span>Attendance</span>
              <span>Leave</span>
              <span className="text-right">Net pay</span>
            </div>
            <ul className="divide-y">
              {people.map((p) => {
                const employee = "/hr/employees/" + p.id
                const detail = employee + "?week=" + week
                return (
                  <li
                    key={p.id}
                    className="grid grid-cols-2 items-center gap-x-4 gap-y-3 px-4 py-4 text-sm [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,1.5fr)_1fr_1fr_minmax(0,1.2fr)]"
                  >
                    <div className="grid gap-1">
                      <Link className="w-fit font-medium hover:underline" href={detail}>
                        {p.name} {p.businessRef && " · " + p.businessRef}
                      </Link>
                      {p.rateCents && p.currency && p.payType ? (
                        <span className="text-xs text-muted-foreground">
                          {formatMoney(p.rateCents, p.currency)} {PAY_LABELS[p.payType]}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">No rate</span>
                      )}
                    </div>
                    <div className="grid gap-1 tabular-nums">
                      <span>
                        {p.minutes === null ? "Open shift" : formatHours(p.minutes) + " worked"}
                      </span>
                      {!!p.overtimeMinutes && (
                        <span className="text-xs text-muted-foreground">
                          {formatHours(p.overtimeMinutes)} overtime
                        </span>
                      )}
                    </div>
                    <div className="grid gap-1">
                      {p.paid > 0 && <span>{formatDays(p.paid)} paid</span>}
                      {p.unpaid > 0 && <span>{formatDays(p.unpaid)} unpaid</span>}
                      {p.pendingId && (
                        <span className="text-muted-foreground">Awaiting approval</span>
                      )}
                      {!p.paid && !p.unpaid && !p.pendingId && (
                        <span className="text-muted-foreground">No approved leave</span>
                      )}
                    </div>
                    <div className="row-start-1 col-start-2 grid justify-items-end gap-1 text-right lg:col-auto lg:row-auto">
                      {p.grossCents !== null && p.currency ? (
                        <span className="font-semibold tabular-nums">
                          {formatMoney(p.netCents ?? p.grossCents, p.currency)}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            {p.currency}
                          </span>
                        </span>
                      ) : (
                        p.flags.map((flag) =>
                          flag.startsWith("Review adjustment") ? (
                            <span key={flag} className="text-danger">
                              {flag}
                            </span>
                          ) : (
                            <Link
                              key={flag}
                              href={
                                flag === "Set pay rate" ||
                                flag === "Check pay rate" ||
                                flag === "Check employment dates"
                                  ? employee + "/edit"
                                  : flag === "Review leave" && canApprove
                                    ? "/hr/leave#leave-" + p.pendingId
                                    : detail
                              }
                              className="text-sm font-medium underline underline-offset-4"
                            >
                              {flag}
                            </Link>
                          ),
                        )
                      )}
                    </div>
                    {p.currency && (
                      <div className="col-span-full flex flex-wrap items-center justify-between gap-3">
                        <div className="grid min-w-0 gap-1 text-xs text-muted-foreground tabular-nums">
                          {!!p.items?.length && (
                            <>
                              {p.baseCents !== null && (
                                <span>Base pay {formatMoney(p.baseCents, p.currency)}</span>
                              )}
                              {p.items.map((i, index) => (
                                <span key={i.kind + index}>
                                  {payLabels[i.kind]} · {i.label}:{" "}
                                  {formatMoney(
                                    signedPayItem(i),
                                    p.adjustmentCurrency ?? p.currency ?? "",
                                  )}{" "}
                                  {p.adjustmentCurrency}
                                </span>
                              ))}
                              {p.grossCents !== null && (
                                <span className="font-medium text-foreground">
                                  Gross pay {formatMoney(p.grossCents, p.currency)}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        {!frozen && !data.overlap && (
                          <PayrollAdjustments
                            key={revision}
                            target={{
                              orgId: data.orgId,
                              week,
                              frequency: data.frequency,
                              overtime,
                              revision,
                            }}
                            name={p.name}
                            employeeId={p.id}
                            currency={p.currency}
                            end={report.end}
                            base={p.baseCents}
                            items={p.items}
                            changedCurrency={
                              !!p.adjustmentCurrency && p.adjustmentCurrency !== p.currency
                            }
                          />
                        )}
                        {(run?.status === "approved" || run?.status === "paid") && (
                          <Link
                            className="font-medium underline underline-offset-4"
                            href={"/print/payslip/" + run.id + "?employee=" + p.id}
                            target="_blank"
                            rel="noopener noreferrer"
                            prefetch={false}
                          >
                            View payslip<span className="sr-only"> for {p.name}</span>
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </Card>
          {data.journal.length > 0 && (
            <details className="text-sm">
              <summary className="w-fit cursor-pointer font-medium">Payroll journal</summary>
              <ul className="mt-3 divide-y">
                {data.journal.map((row) => (
                  <li
                    key={row.account + row.currency + Math.sign(row.cents)}
                    className="flex flex-wrap justify-between gap-2 py-2"
                  >
                    <span className="capitalize">
                      {row.account.replaceAll("_", " ")}{" "}
                      <span className="text-muted-foreground">
                        {new Date(row.posted_at).toLocaleDateString("en", {
                          timeZone: report.timeZone,
                          dateStyle: "medium",
                        })}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {row.cents > 0 ? "Debit" : "Credit"}{" "}
                      {formatMoney(Math.abs(row.cents), row.currency)} {row.currency}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-muted-foreground">
                Deductions remain payable. Recording net pay does not remit them.
              </p>
            </details>
          )}
          <details className="text-sm">
            <summary className="w-fit cursor-pointer font-medium">How pay is calculated</summary>
            <div className="mt-3 grid max-w-2xl gap-2 leading-relaxed text-muted-foreground">
              <p>
                Hourly pay uses completed shifts, including {overtime}× pay for time over{" "}
                {weeklyHours} hours in a Monday–Sunday week. An approved paid day adds {weeklyHours}{" "}
                hours divided by {workDays} scheduled days. Holidays and non-working days don’t use
                leave.
              </p>
              <p>
                Annual salary is divided by{" "}
                {data.frequency === "weekly" ? 52 : data.frequency === "monthly" ? 12 : 24} and
                prorated for scheduled days employed, less unpaid leave. Paid leave is already
                included.
              </p>
              <p>
                Allowances and bonuses increase gross pay. Deductions, taxes and employee
                contributions reduce net pay. Enter these manually before submission. Drafts use
                current rates and schedules. Recording a payment posts the approved net amount to
                Finance, without transferring funds.
              </p>
            </div>
          </details>
        </div>
      )}
    </div>
  )
}
