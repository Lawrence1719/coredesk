import { requireOrg } from "@templates/auth/guards"
import { PageHeader } from "@templates/ui/card"
import { StatusBadge } from "@templates/ui/status-badge"
import { WorkflowStepper } from "@templates/ui/workflow-stepper"
import type { Metadata } from "next"

import { RecordSections } from "@/components/record-sections"
import { RecordTable } from "@/components/record-table"
import { UiKit } from "@/components/ui-kit"
import { calculatedPage, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "UI kit" }

export default async function UiKitPage({ searchParams }: PageProps<"/settings/ui-kit">) {
  const { orgId } = await requireOrg()
  const sp = await searchParams
  const samples = [
    { name: "Coffee beans", category: "Pantry", units: 24 },
    { name: "Paper cups", category: "Supplies", units: 120 },
    { name: "Oat milk", category: "Pantry", units: 8 },
    { name: "Filter paper", category: "Supplies", units: 40 },
  ]
  const { rows, pagination } = calculatedPage(
    samples.filter((s) => !sp.category || s.category === sp.category),
    tableParams(sp),
    (s) => s.name,
    { name: (s) => s.name, category: (s) => s.category, units: (s) => s.units },
  )
  return (
    <div className="grid gap-8">
      <PageHeader
        title="UI kit"
        description="The shared pieces every module uses: tables, dialogs, toasts, dropdowns, date pickers and error messages. Try them here."
      />
      <section className="grid min-w-0 gap-3">
        <h2 className="font-semibold">Data table</h2>
        <p className="text-sm text-muted-foreground">
          Try sorting and filtering sample stock. Column choices are saved in this browser.
        </p>
        <RecordTable
          scope={orgId}
          label="Sample stock"
          {...pagination}
          search="Search products…"
          filters={[
            {
              key: "category",
              label: "All categories",
              options: ["Pantry", "Supplies"].map((value) => ({ value, label: value })),
            },
          ]}
          columns={[
            { key: "name", label: "Product", sortable: true },
            { key: "category", label: "Category", sortable: true, secondary: true },
            { key: "units", label: "On hand", sortable: true, numeric: true },
          ]}
          rows={rows.map((row) => ({ id: row.name, label: row.name, cells: row }))}
        />
      </section>
      <section className="grid min-w-0 gap-3">
        <h2 className="font-semibold">Record details</h2>
        <p className="text-sm text-muted-foreground">
          Sample product. Use the arrow keys to switch tabs or copy the address to share a view.
        </p>
        <RecordSections
          panels={{
            overview: <p>Coffee beans · 24 bags on hand</p>,
            activity: <p>Received 24 bags at the front counter.</p>,
            attachments: <p>Roasting guide.pdf · 124 KB</p>,
            history: <p>Sam updated the product name to Coffee beans.</p>,
          }}
        />
      </section>
      <section className="grid min-w-0 gap-4">
        <h2 className="font-semibold">Status and workflow</h2>
        <div className="flex flex-wrap gap-2">
          <StatusBadge>Draft</StatusBadge>
          <StatusBadge tone="active">In progress</StatusBadge>
          <StatusBadge tone="waiting">Pending approval</StatusBadge>
          <StatusBadge tone="success">Approved</StatusBadge>
          <StatusBadge tone="danger">Rejected</StatusBadge>
          <StatusBadge tone="stopped">Cancelled</StatusBadge>
        </div>
        <p className="text-sm text-muted-foreground">
          Sample request awaiting review. Progress is read-only. Approval actions stay in the inbox.
        </p>
        <WorkflowStepper
          steps={[
            { label: "Draft", state: "complete" },
            { label: "Pending approval", state: "waiting" },
            { label: "Approved", state: "upcoming" },
            { label: "Completed", state: "upcoming" },
          ]}
        />
      </section>
      <UiKit />
    </div>
  )
}
