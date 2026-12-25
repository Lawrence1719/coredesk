import type { PayrollCommand } from "@templates/hr"
import { formatMoney, frequencyLabels } from "@templates/hr/definitions"
import { StatusBadge } from "@templates/ui/status-badge"
import Link from "next/link"
import type { payrollReview } from "@/lib/payroll"
import { formatLongDay, formatRange } from "./hr-format"
import { PayrollActions } from "./payroll-actions"

type Review = Awaited<ReturnType<typeof payrollReview>>

export function PayrollStage({ data }: { data: Review }) {
  const { report, run, orgId, revision, changed, blockedReason } = data
  const { week, end, overtime, timeZone } = report
  const status = run?.status ?? "draft"
  const actions: Exclude<PayrollCommand["action"], "adjust">[] = []
  const time = new Intl.DateTimeFormat("en", { timeZone, dateStyle: "medium", timeStyle: "short" })
  const timeline = data.previous
    .flatMap((item) =>
      item.returnedAt
        ? [{ id: item.id, label: `Returned ${time.format(item.returnedAt)} · ${item.reason}` }]
        : [],
    )
    .reverse()
  if (run) {
    timeline.push({
      id: "submitted",
      label: `Submitted by ${run.submittedBy} · ${time.format(run.submittedAt)}`,
    })
    if (run.reviewedAt)
      timeline.push({
        id: "reviewed",
        label: `${status === "returned" ? "Returned" : "Approved"} by ${run.reviewedBy} · ${time.format(run.reviewedAt)}`,
      })
    if (run.paidAt)
      timeline.push({
        id: "paid",
        label: `Payment recorded by ${run.paidBy} · ${time.format(run.paidAt)}`,
      })
  }
  let description =
    blockedReason ?? "Submit the completed period for a different HR manager to approve."
  if (status === "submitted") {
    actions.push("return")
    if (!changed && !run?.mine) actions.push("approve")
    description = changed
      ? "Pay inputs changed after submission. Return this period for a fresh review."
      : run?.mine
        ? "Waiting for another HR manager. You can withdraw the submission to make changes."
        : "Check the submitted amounts. Approval locks this period but does not record payment."
  } else if (status === "approved") {
    actions.push("pay")
    description = "Amounts are locked. Record payment only after everyone has been paid in full."
  } else if (status === "paid") {
    description = data.netTotals.some((t) => t.cents > 0)
      ? `Recorded in Finance · Reference: ${run?.reference}`
      : `No cash due · Reference: ${run?.reference}`
  } else if (!blockedReason) actions.push("submit")
  const summary = `${formatRange(week, end)} · Net pay: ${data.netTotals.map((t) => formatMoney(t.cents, t.currency) + " " + t.currency).join(" + ")}`
  return (
    <section
      aria-label="Payroll status"
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3"
    >
      <div className="grid min-w-0 flex-1 basis-72 gap-1.5 text-sm [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            tone={
              status === "paid"
                ? "success"
                : status === "approved"
                  ? "active"
                  : status === "draft"
                    ? "neutral"
                    : "waiting"
            }
          >
            {
              {
                draft: "Draft",
                submitted: "Awaiting approval",
                approved: "Approved · locked",
                returned: "Returned",
                paid: "Paid",
              }[status]
            }
          </StatusBadge>
          {run && <span className="text-xs text-muted-foreground">{timeline.at(-1)?.label}</span>}
        </div>
        {run?.returnReason && <p>Reason: {run.returnReason}</p>}
        <p>{description}</p>
        {data.overlap && (
          <Link
            className="w-fit underline underline-offset-4"
            href={"/hr/payroll?week=" + data.overlap.week + "&frequency=" + data.overlap.frequency}
          >
            {frequencyLabels[data.overlap.frequency]} from {formatLongDay(data.overlap.week)}
          </Link>
        )}
        {timeline.length > 1 && (
          <details className="text-xs text-muted-foreground">
            <summary className="w-fit cursor-pointer">Earlier steps</summary>
            {timeline.slice(0, -1).map((item) => (
              <p key={item.id} className="mt-1">
                {item.label}
              </p>
            ))}
          </details>
        )}
      </div>
      {actions.length > 0 && (
        <PayrollActions
          key={revision}
          target={{ orgId, week, frequency: data.frequency, overtime, revision }}
          actions={actions}
          mine={!!run?.mine}
          summary={summary}
        />
      )}
    </section>
  )
}

export function PayrollQueue({ data }: { data: Review }) {
  const other = data.queue.filter(
    (item) => item.week !== data.report.week || item.frequency !== data.frequency,
  )
  if (!other.length) return null
  return (
    <details className="text-sm">
      <summary className="w-fit cursor-pointer font-medium">
        Other periods awaiting approval or payment ({other.length})
      </summary>
      <ul className="mt-2 grid max-h-56 divide-y overflow-auto rounded-lg border">
        {other.map((item) => (
          <li key={item.week}>
            <Link
              className="flex flex-wrap justify-between gap-2 px-4 py-3 hover:bg-accent"
              href={"/hr/payroll?week=" + item.week + "&frequency=" + item.frequency}
            >
              {frequencyLabels[item.frequency]} from {formatLongDay(item.week)}{" "}
              <span>
                {item.status === "approved" ? "Approved · unpaid" : "Awaiting approval"} →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  )
}
