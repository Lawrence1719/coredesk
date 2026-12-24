import { can, requirePermission } from "@templates/auth/guards"
import { directory, hrSummary, listDepartments, listEmployees } from "@templates/hr"
import { EMPLOYMENT_LABELS } from "@templates/hr/definitions"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { Plus } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Staff" }

const timeFmt = (tz: string) =>
  new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: tz })

export default async function StaffPage({ searchParams }: PageProps<"/hr">) {
  const { orgId } = await requirePermission({ hr: ["self"] }).catch(() => redirect("/dashboard"))
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const [canRead, canManage, canApprove, departments] = await Promise.all([
    can({ hr: ["read"] }),
    can({ hr: ["manage"] }),
    can({ hr: ["approve"] }),
    listDepartments({ orgId }),
  ])
  const table = tableParams(raw)
  const [summary, full, dir] = await Promise.all([
    canRead ? hrSummary({ orgId }) : null,
    canRead ? listEmployees({ orgId }, raw, table) : null,
    canRead ? null : directory({ orgId }, raw, table),
  ])
  type StaffRow = NonNullable<typeof full>["rows"][number]
  type DirectoryRow = NonNullable<typeof dir>["rows"][number]
  const rows: (StaffRow | DirectoryRow)[] = full?.rows ?? dir?.rows ?? []
  const time = summary ? timeFmt(summary.timeZone) : null

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Staff"
        description={
          canRead
            ? "Everyone who works here, who's in today and who's off."
            : "Who's who and how to reach them."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/hr/me"
              className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
            >
              My time & leave
            </Link>
            {canApprove && (
              <Link
                href="/hr/leave"
                className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
              >
                Leave
              </Link>
            )}
            {canRead && (
              <Link
                href="/hr/time"
                className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
              >
                Timesheets
              </Link>
            )}
            {canManage && (
              <>
                <Link
                  href="/hr/setup"
                  className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
                >
                  Setup
                </Link>
                <Link
                  href="/hr/employees/new"
                  className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 [&_svg]:size-4"
                >
                  <Plus /> Add employee
                </Link>
              </>
            )}
          </div>
        }
      />

      {summary && time && (
        <div className="grid gap-3 lg:grid-cols-4">
          <div className="rounded-xl border px-4 py-3">
            <p className="text-xs text-muted-foreground">People</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{summary.headcount}</p>
          </div>
          <div className="rounded-xl border px-4 py-3">
            <p className="text-xs text-muted-foreground">
              Clocked in now · {summary.clockedIn.length}
            </p>
            <p className="mt-1 truncate text-sm">
              {summary.clockedIn.length
                ? summary.clockedIn.map((c) => `${c.name} (${time.format(c.since)})`).join(", ")
                : "Nobody"}
            </p>
          </div>
          <div className="rounded-xl border px-4 py-3">
            <p className="text-xs text-muted-foreground">Off today · {summary.offToday.length}</p>
            <p className="mt-1 truncate text-sm">
              {summary.offToday.length ? summary.offToday.map((o) => o.name).join(", ") : "Nobody"}
            </p>
          </div>
          <Link href="/hr/leave" className="rounded-xl border px-4 py-3 hover:bg-muted/50">
            <p
              className={cn(
                "text-xs text-muted-foreground",
                summary.pendingRequests > 0 && "text-warning",
              )}
            >
              Leave waiting for approval
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{summary.pendingRequests}</p>
          </Link>
        </div>
      )}

      <RecordTable
        scope={orgId}
        label={full ? "Staff" : "Directory"}
        {...pageInfo(table, rows)}
        search="Name, title or email…"
        filters={[
          {
            key: "department",
            label: "All departments",
            options: departments.map((d) => ({ value: d.id, label: d.name })),
          },
          ...(full
            ? [
                {
                  key: "status",
                  label: "Current staff",
                  options: [{ value: "left", label: "People who left" }],
                },
              ]
            : []),
        ]}
        empty="No employees yet."
        emptyDescription={
          canManage ? "Add an employee to start building your directory." : undefined
        }
        columns={[
          { key: "name", label: "Name", sortable: true },
          { key: "department", label: "Department", sortable: true, secondary: true },
          ...(full
            ? [
                { key: "manager", label: "Reports to", sortable: true, secondary: true },
                { key: "type", label: "Type", sortable: true, secondary: true },
              ]
            : []),
          { key: "contact", label: "Contact", sortable: true },
        ]}
        rows={rows.map((e) => {
          const href = `/hr/employees/${e.id}`
          return {
            id: e.id,
            label: e.name,
            links: full ? [{ href, label: "Open employee" }] : [],
            cells: {
              name: (
                <>
                  {full ? (
                    <Link href={href} className="hover:underline">
                      {e.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{e.name}</span>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {e.jobTitle ?? "—"}
                    {"linked" in e && !e.linked && " · no app account"}
                  </span>
                </>
              ),
              department: e.departmentName ?? "—",
              ...("employmentType" in e
                ? { manager: e.managerName ?? "—", type: EMPLOYMENT_LABELS[e.employmentType] }
                : {}),
              contact: (
                <div className="text-muted-foreground">
                  {e.workEmail}
                  {e.phone && <span className="block">{e.phone}</span>}
                </div>
              ),
            },
          }
        })}
      />
    </div>
  )
}
