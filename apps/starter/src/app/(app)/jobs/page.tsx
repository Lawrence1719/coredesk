import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  JOB_STATUSES,
  type JobStatus,
  jobsSummary,
  listJobs,
  STATUS_LABELS,
} from "@templates/jobs"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { JobStatusBadge } from "@/components/jobs"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Jobs" }

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const { orgId } = await requirePermission({ job: ["read"] }).catch(() => redirect("/dashboard"))
  const sp = await searchParams
  const table = tableParams(sp)
  const raw = sp.status
  const status = JOB_STATUSES.includes(raw as JobStatus) ? (raw as JobStatus) : undefined
  const [rows, sum, canWrite, canSeeMoney] = await Promise.all([
    listJobs(orgId, { table, status }),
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

      <RecordTable
        filters={[
          {
            key: "status",
            label: "All statuses",
            options: JOB_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
          },
        ]}
        scope={orgId}
        label="Jobs"
        {...pageInfo(table, rows)}
        search="Job, customer or assignee…"
        empty="No jobs yet."
        emptyDescription={canWrite ? "Create a job to track work for a customer." : undefined}
        columns={[
          { key: "number", label: "Job", sortable: true },
          { key: "customer", label: "Customer", sortable: true, secondary: true },
          { key: "stage", label: "Stage", secondary: true },
          ...(canSeeMoney
            ? [{ key: "price", label: "Price", numeric: true, secondary: true }]
            : []),
          ...(canSeeMoney
            ? [{ key: "margin", label: "Margin so far", numeric: true, secondary: true }]
            : []),
          { key: "status", label: "Status", sortable: true },
        ]}
        rows={rows.map((j) => {
          return {
            id: j.id,
            label: j.number,
            links: [{ label: "Open record", href: `/jobs/${j.id}` }],
            cells: {
              number: (
                <>
                  <Link href={`/jobs/${j.id}`} className="font-medium hover:underline">
                    {j.number} · {j.title}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {j.dueOn ? `Due ${j.dueOn}` : "No due date"}
                    {j.assigneeName && ` · ${j.assigneeName}`}
                  </span>
                </>
              ),
              customer: j.customerName,
              stage: (
                <div className="text-muted-foreground">
                  {j.stagesDone >= j.stages.length ? "All done" : j.stages[j.stagesDone]} (
                  {j.stagesDone}/{j.stages.length})
                </div>
              ),
              price: canSeeMoney ? (
                <div className="text-right tabular-nums">
                  {formatMoney(j.costing.price, j.currency)}
                </div>
              ) : null,
              margin: canSeeMoney ? (
                <div
                  className={`text-right tabular-nums ${j.costing.margin < 0 ? "text-danger" : ""}`}
                >
                  {j.status === "draft" ? "—" : formatMoney(j.costing.margin, j.currency)}
                </div>
              ) : null,
              status: <JobStatusBadge status={j.status} />,
            },
          }
        })}
      />
    </div>
  )
}
