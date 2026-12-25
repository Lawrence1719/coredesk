import { AuthError } from "@templates/auth/guards"
import { payKinds, payLabels } from "@templates/hr/definitions"
import { payrollReview } from "@/lib/payroll"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const headers = { "Cache-Control": "no-store" }
  const data = await payrollReview(
    params.get("week") ?? undefined,
    params.get("overtime") ?? undefined,
    params.get("frequency") ?? undefined,
  ).catch((e) => {
    if (e instanceof AuthError) return null
    throw e
  })
  if (!data) return new Response("Forbidden", { status: 403, headers })
  const { report, revision, run } = data
  const status =
    run?.status === "paid"
      ? "Paid"
      : run?.status === "approved"
        ? "Approved"
        : run?.status === "submitted"
          ? "Submitted"
          : null
  if (params.get("revision") !== revision)
    return new Response("Payroll changed. Reload the period and review it before exporting.", {
      status: 409,
      headers,
    })
  return spreadsheetResponse(request, `payroll-review-${report.week}`, [
    [
      "Period starting",
      "Time zone",
      "Employee ID",
      "Employee",
      "Pay basis",
      "Currency",
      "Rate",
      "Worked minutes",
      "Overtime minutes",
      "Hourly overtime multiplier",
      "Paid leave days",
      "Unpaid leave days",
      "Scheduled days",
      "Workdays per week",
      "Weekly hours",
      status ? "Gross pay" : "Estimated gross",
      "Review",
      "Period ending",
      "Frequency",
      "Base pay",
      ...payKinds.map((k) => payLabels[k]),
      "Net pay",
      "Adjustment details",
      "Employee reference",
      "Payroll reference",
    ],
    ...report.people.map((p) => [
      report.week,
      report.timeZone,
      p.id,
      p.name,
      p.payType,
      p.currency,
      p.rateCents === null ? null : p.rateCents / 100,
      p.minutes,
      p.overtimeMinutes,
      p.payType === "hourly" ? Number(report.overtime) : null,
      p.paid / 2,
      p.unpaid / 2,
      p.scheduled,
      report.workDays,
      report.weeklyHours,
      p.grossCents === null ? null : p.grossCents / 100,
      status ||
        p.flags.join("; ") ||
        (report.week >= report.current ? "Period not closed" : "Calculated"),
      report.end,
      data.frequency,
      p.baseCents === null ? null : (p.baseCents ?? p.grossCents ?? 0) / 100,
      ...payKinds.map(
        (k) => (p.items ?? []).filter((i) => i.kind === k).reduce((n, i) => n + i.cents, 0) / 100,
      ),
      p.grossCents === null ? null : (p.netCents ?? p.grossCents) / 100,
      (p.items ?? [])
        .map((i) => payLabels[i.kind] + ": " + i.label + " " + (i.cents / 100).toFixed(2))
        .join("; "),
      p.businessRef ?? null,
      run?.businessRef ?? null,
    ]),
  ])
}
