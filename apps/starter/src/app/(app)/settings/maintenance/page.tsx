import { Card, PageHeader } from "@templates/ui/card"
import { ChevronRight } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { MaintenanceControl, RefreshStatus } from "@/components/maintenance"
import { type Finding, getMaintenance } from "@/lib/maintenance"

export const metadata = { title: "System & maintenance" }
function stamp(at: Date) {
  return at.toISOString().slice(0, 16).replace("T", " ") + " UTC"
}

function Findings({ rows }: { rows: Finding[] }) {
  return (
    <ul className="divide-y text-sm">
      {rows.map((row) => (
        <li key={row.label}>
          <Link
            href={row.href}
            className="flex items-center gap-3 rounded-sm py-3 hover:underline focus-visible:ring-2"
          >
            <span className="flex-1">{row.label}</span>
            <span className={row.count ? "font-medium text-warning" : "text-muted-foreground"}>
              {row.count ? row.count + " to review" : "None"}
            </span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default async function MaintenancePage() {
  const data = await getMaintenance()
  if (!data) notFound()
  const { name, orgId, state, canAudit, health, jobs, checks } = data
  return (
    <div className="grid min-w-0 max-w-4xl gap-5">
      <PageHeader
        title="System & maintenance"
        description={"Review system health and manage operations for " + name + "."}
        actions={<RefreshStatus />}
      />
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="flex items-center gap-2 font-semibold">
            <span
              className={
                state.active ? "size-2 rounded-full bg-warning" : "size-2 rounded-full bg-success"
              }
            />
            {state.active ? "Operations paused" : "Operations active"}
          </h2>
          {state.until ? (
            <>
              <p className="mt-1 break-words text-sm">{state.reason}</p>
              <p className="text-sm text-muted-foreground">Resumes at {stamp(state.until)}</p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              Staff and customers can submit new work.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {canAudit && (
            <Link href="/settings/audit-log" className="text-muted-foreground hover:underline">
              Audit log
            </Link>
          )}
          <MaintenanceControl
            key={orgId + state.revision + state.active}
            name={name}
            orgId={orgId}
            revision={state.revision}
            active={state.active}
          />
        </div>
      </Card>
      <Card className="px-5 pt-4 pb-1">
        <h2 className="font-semibold">Business health</h2>
        <div className="mt-1 flex justify-between gap-3 border-b py-3 text-sm">
          <span>Database</span>
          <span className="text-success">Connected</span>
        </div>
        <Findings rows={health} />
      </Card>
      <Card className="px-5 pt-4 pb-1">
        <h2 className="font-semibold">Scheduled jobs</h2>
        <p className="mt-1 mb-2 text-sm text-muted-foreground">
          Shared daily run at 00:00 UTC. A finished job can still have individual delivery failures.
        </p>
        <ul className="divide-y text-sm">
          {jobs.map((job) => (
            <li key={job.key} className="flex items-center justify-between gap-3 py-3">
              <span>{job.label}</span>
              <span className="flex flex-wrap items-center justify-end gap-x-5 text-right">
                {job.at && (
                  <time
                    dateTime={job.at.toISOString()}
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {stamp(job.at)}
                  </time>
                )}
                <span
                  className={
                    job.status === "Finished"
                      ? "text-success"
                      : job.status === "Not observed"
                        ? "text-muted-foreground"
                        : "font-medium"
                  }
                >
                  {job.status}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="px-5 pt-4 pb-1">
        <h2 className="font-semibold">Data integrity</h2>
        <p className="mt-1 mb-2 text-sm text-muted-foreground">
          {checks.length
            ? "Review records in their original workspace. These checks never change data."
            : "No checks available for your enabled modules and access."}
        </p>
        <Findings rows={checks} />
      </Card>
    </div>
  )
}
