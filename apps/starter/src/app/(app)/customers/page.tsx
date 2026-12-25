import { can, requirePermission } from "@templates/auth/guards"
import { customerFilterSchema, customerTags, listCustomers } from "@templates/crm"
import { CUSTOMER_STATUSES, STATUS_LABELS } from "@templates/crm/definitions"
import { PageHeader } from "@templates/ui/card"
import { ExportMenu } from "@templates/ui/export-menu"
import { Building2, UserRound } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { StatusBadge, Tags } from "@/components/crm-badges"
import { QuickCreate } from "@/components/quick-create"
import { RecordTable } from "@/components/record-table"
import { SpreadsheetImport } from "@/components/spreadsheet-import"
import { timeAgo } from "@/components/time-ago"

export const metadata: Metadata = { title: "Customers" }

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const { orgId, user } = await requirePermission({ customer: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const filter = customerFilterSchema.parse(raw)
  const canReadDeals = await can({ deal: ["read"] })
  if (!canReadDeals && filter.sort?.replace(/^-/, "") === "deals") delete filter.sort
  const [{ rows, total, page, pageSize }, tags, canWrite] = await Promise.all([
    listCustomers({ orgId, userId: user.id }, filter),
    customerTags({ orgId }),
    can({ customer: ["write"] }),
  ])

  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (v !== undefined && v !== "" && !(k === "page" && v === 1)) p.set(k, String(v))
    const s = p.toString()
    return s ? `?${s}` : ""
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Customers"
        description="Companies and people you sell to, with their contacts, deals and history."
        actions={
          <div key={orgId} className="flex flex-wrap gap-2">
            {canWrite && <SpreadsheetImport orgId={orgId} kind="customers" />}
            <ExportMenu href={`/customers/export${qs({ page: undefined })}`} />
            {canWrite && <QuickCreate orgId={orgId} kind="customer" />}
          </div>
        }
      />

      <RecordTable
        scope={orgId}
        editor={canWrite ? "customer" : undefined}
        label="Customers"
        page={page}
        pageSize={pageSize}
        total={total}
        search="Name, email, phone or contact…"
        filters={[
          {
            key: "status",
            label: "Any status",
            options: CUSTOMER_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
          },
          {
            key: "owner",
            label: "Any owner",
            options: [
              { value: "me", label: "Mine" },
              { value: "none", label: "No owner" },
            ],
          },
          ...(tags.length
            ? [
                {
                  key: "tag",
                  label: "Any tag",
                  options: tags.map((value) => ({ value, label: value })),
                },
              ]
            : []),
        ]}
        exportUrl={`/customers/export${qs({ page: undefined })}`}
        empty="No customers yet."
        emptyDescription={
          canWrite
            ? "Add a customer to keep their contact details and history together."
            : undefined
        }
        columns={[
          { key: "name", label: "Name", sortable: true },
          { key: "status", label: "Status", sortable: true },
          { key: "owner", label: "Owner", sortable: true, secondary: true },
          ...(canReadDeals
            ? [
                {
                  key: "deals",
                  label: "Open deals",
                  sortable: true,
                  numeric: true,
                  secondary: true,
                },
              ]
            : []),
          { key: "updated", label: "Updated", sortable: true, secondary: true },
        ]}
        rows={rows.map((c) => {
          const Icon = c.kind === "company" ? Building2 : UserRound
          return {
            id: c.id,
            label: c.name,
            links: [
              { label: "Open record", href: `/customers/${c.id}` },
              ...(canWrite
                ? [{ label: "Edit on full page", href: `/customers/${c.id}/edit` }]
                : []),
            ],
            cells: {
              name: (
                <>
                  <div className="flex items-start gap-2.5">
                    <Icon
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-label={c.kind === "company" ? "Company" : "Person"}
                    />
                    <div className="grid min-w-0 gap-1">
                      <Link href={`/customers/${c.id}`} className="font-medium hover:underline">
                        {c.name}{" "}
                        {c.businessRef && (
                          <span className="block font-mono text-xs font-normal text-muted-foreground">
                            {c.businessRef}
                          </span>
                        )}
                      </Link>
                      {(c.email || c.phone) && (
                        <span className="truncate text-xs text-muted-foreground">
                          {[c.email, c.phone].filter(Boolean).join(" · ")}
                        </span>
                      )}
                      <Tags tags={c.tags} />
                    </div>
                  </div>
                </>
              ),
              status: <StatusBadge status={c.status} />,
              owner: c.ownerName ?? <span className="text-muted-foreground">—</span>,
              deals: canReadDeals ? (
                <div className="text-right tabular-nums">
                  {c.openDeals || <span className="text-muted-foreground">0</span>}
                </div>
              ) : null,
              updated: (
                <div className="whitespace-nowrap text-muted-foreground">
                  {timeAgo(c.updatedAt)}
                </div>
              ),
            },
          }
        })}
      />
    </div>
  )
}
