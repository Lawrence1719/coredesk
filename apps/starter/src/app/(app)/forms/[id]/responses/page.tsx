import { requirePermission } from "@templates/auth/guards"
import { displayAnswer, FormError, listSubmissions } from "@templates/forms"
import { PageHeader } from "@templates/ui/card"
import { ExportMenu } from "@templates/ui/export-menu"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { RecordReference } from "@/components/record-reference"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Responses" }

const fmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })

export default async function ResponsesPage({
  params,
  searchParams,
}: PageProps<"/forms/[id]/responses">) {
  const ctx = await requirePermission({ response: ["read"] }).catch(() => redirect("/dashboard"))
  const table = tableParams(await searchParams)
  const { id } = await params
  const { form, fields, rows } = await listSubmissions(ctx, id, undefined, table).catch((e) => {
    if (e instanceof FormError) notFound()
    throw e
  })

  const pagination = pageInfo(table, rows)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Link href={`/forms/${id}`} className="text-sm text-muted-foreground hover:text-foreground">
        ← {form.title}
      </Link>
      <PageHeader
        title="Responses"
        description={`${table.q ? "Filtered responses" : "Responses"} to ${form.title}.`}
        actions={
          (!!table.q || table.page > 1 || pagination.total > 0) && (
            <ExportMenu href={`/forms/${id}/responses/export`} label="Export all" />
          )
        }
      />
      <RecordTable
        label="Responses"
        scope={ctx.orgId}
        {...pagination}
        search="Email or answer…"
        empty="No responses yet."
        emptyDescription={
          form.status === "draft"
            ? "Publish the form and share its link to start collecting responses."
            : undefined
        }
        columns={[
          { key: "submitted", label: "Submitted", sortable: true },
          ...fields.map((f) => ({ key: "field:" + f.id, label: f.label })),
        ]}
        rows={rows.map((r) => ({
          id: r.id,
          label: fmt.format(r.createdAt),
          cells: {
            submitted: (
              <div className="min-w-32 text-muted-foreground">
                {fmt.format(r.createdAt)} <RecordReference code={r.businessRef} />
                {r.submitterEmail && <span className="block text-xs">{r.submitterEmail}</span>}
              </div>
            ),
            ...Object.fromEntries(
              fields.map((f) => [
                "field:" + f.id,
                <div key={f.id} className="min-w-32 max-w-60 whitespace-pre-line">
                  {displayAnswer(r.data[f.id])}
                </div>,
              ]),
            ),
          },
        }))}
      />
    </div>
  )
}
