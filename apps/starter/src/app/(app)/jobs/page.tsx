import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  JOB_STATUSES,
  type JobStatus,
  jobsSummary,
  listJobs,
  STATUS_LABELS,
} from "@templates/jobs"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { JobStatusBadge } from "@/components/jobs"

export const metadata: Metadata = { title: "Jobs" }

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const { orgId } = await requirePermission({ job: ["read"] }).catch(() => redirect("/dashboard"))
  const raw = (await searchParams).status
  const status = JOB_STATUSES.includes(raw as JobStatus) ? (raw as JobStatus) : undefined
  const [rows, sum, canWrite, canSeeMoney] = await Promise.all([
    listJobs(orgId, { status }),
    jobsSummary(orgId),
    can({ job: ["write"] }),
    can({ job: ["manage"] }),
  ])
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Jobs"
        description="Custom work for customers: what it took, against what was quoted."
        actions={
          canWrite ? (
            <Link
              href="/jobs/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              New job
            </Link>
          ) : null
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Not started", sum.draft, "draft"],
          ["In progress", sum.inProgress, "in_progress"],
          ["Waiting for sign-off", sum.awaitingSignOff, "awaiting_signoff"],
          ["Done, to invoice", sum.toInvoice, "completed"],
        ].map(([label, n, s]) => (
          <Link
            key={s as string}
            href={`/jobs?status=${s}`}
            className="rounded-xl border p-4 hover:bg-accent"
          >
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{n}</p>
          </Link>
        ))}
      </div>
      <nav className="flex flex-wrap gap-1.5 text-xs" aria-label="Filter by status">
        <Link
          href="/jobs"
          className={`rounded-full border px-2.5 py-1 ${!status ? "bg-accent font-medium" : "hover:bg-accent"}`}
        >
          All
        </Link>
        {JOB_STATUSES.map((s) => (
          <Link
            key={s}
            href={`/jobs?status=${s}`}
            className={`rounded-full border px-2.5 py-1 ${status === s ? "bg-accent font-medium" : "hover:bg-accent"}`}
          >
            {STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No jobs here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">Customer</th>
                <th className="px-4 py-2 font-medium">Stage</th>
                {canSeeMoney && <th className="px-4 py-2 text-right font-medium">Price</th>}
                {canSeeMoney && <th className="px-4 py-2 text-right font-medium">Margin so far</th>}
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((j) => (
                <tr key={j.id}>
                  <td className="px-4 py-2.5">
                    <Link href={`/jobs/${j.id}`} className="font-medium hover:underline">
                      {j.number} · {j.title}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {j.dueOn ? `Due ${j.dueOn}` : "No due date"}
                      {j.assigneeName && ` · ${j.assigneeName}`}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">{j.customerName}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {j.stagesDone >= j.stages.length ? "All done" : j.stages[j.stagesDone]} (
                    {j.stagesDone}/{j.stages.length})
                  </td>
                  {canSeeMoney && (
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatMoney(j.costing.price, j.currency)}
                    </td>
                  )}
                  {canSeeMoney && (
                    <td
                      className={`px-4 py-2.5 text-right tabular-nums ${j.costing.margin < 0 ? "text-danger" : ""}`}
                    >
                      {j.status === "draft" ? "—" : formatMoney(j.costing.margin, j.currency)}
                    </td>
                  )}
                  <td className="px-4 py-2.5">
                    <JobStatusBadge status={j.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}
