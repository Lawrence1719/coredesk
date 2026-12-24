import { auditFacets, auditFilterSchema, listAuditLog, PAGE_SIZE } from "@templates/audit"
import { requirePermission } from "@templates/auth/guards"
import { PageHeader } from "@templates/ui/card"
import { ExportMenu } from "@templates/ui/export-menu"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { AuditFilters } from "@/components/audit-filters"
import { RecordTable } from "@/components/record-table"

export const metadata: Metadata = { title: "Audit log" }

const fmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })

export default async function AuditLogPage({ searchParams }: PageProps<"/settings/audit-log">) {
  const { orgId } = await requirePermission({ audit: ["read"] }).catch(() => redirect("/dashboard"))

  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const parsed = auditFilterSchema.safeParse(raw)
  const filter = parsed.success ? parsed.data : auditFilterSchema.parse({})
  const [{ rows, total }, facets] = await Promise.all([
    listAuditLog(orgId, filter),
    auditFacets(orgId),
  ])

  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (v !== undefined && v !== "" && !(k === "page" && v === 1)) p.set(k, String(v))
    const s = p.toString()
    return s ? `?${s}` : ""
  }
  const { page: _page, ...exportFilter } = filter

  return (
    // minmax(0,1fr) lets the wide table scroll inside its card instead of stretching the page.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Audit log"
        description="A permanent record of changes in this organization. Entries can't be edited or deleted."
        actions={
          <ExportMenu
            href={`/settings/audit-log/export${qs({ ...exportFilter, page: undefined })}`}
          />
        }
      />

      <AuditFilters actions={facets.actions} actors={facets.actors} />

      <RecordTable
        extraFilters={["q", "action", "actor", "from", "to"]}
        scope={orgId}
        label="Audit log"
        page={filter.page}
        pageSize={PAGE_SIZE}
        total={total}
        empty="No events in this view."
        columns={[
          { key: "when", label: "When", sortable: true },
          { key: "who", label: "Who", sortable: true, secondary: true },
          { key: "what", label: "What", sortable: true },
          { key: "action", label: "Action", sortable: true, secondary: true },
        ]}
        rows={rows.map((r) => {
          return {
            id: r.id,
            label: r.summary,
            cells: {
              when: (
                <div className="whitespace-nowrap text-muted-foreground">
                  <time dateTime={r.createdAt.toISOString()}>{fmt.format(r.createdAt)}</time>
                </div>
              ),
              who: (
                <>
                  <p className="font-medium">{r.actorName ?? "System"}</p>
                  <p className="text-xs text-muted-foreground">{r.actorEmail}</p>
                </>
              ),
              what: r.summary,
              action: (
                <>
                  <code className="rounded bg-muted font-mono text-xs">{r.action}</code>
                </>
              ),
            },
          }
        })}
      />
    </div>
  )
}
