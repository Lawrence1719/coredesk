import { AuthError } from "@templates/auth/guards"
import { payrollReview } from "@/lib/payroll"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const headers = { "Cache-Control": "no-store" }
  const data = await payrollReview(
    params.get("week") ?? undefined,
    params.get("overtime") ?? undefined,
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
    return new Response("Payroll changed. Reload the week and review it before exporting.", {
      status: 409,
      headers,
    })
  return spreadsheetResponse(request, `payroll-review-${report.week}`, [
    [
      "Week starting",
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
        (report.week >= report.current ? "Week not closed" : "Calculated"),
    ]),
  ])
}
