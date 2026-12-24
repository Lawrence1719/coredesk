"use client"

import { Button } from "@templates/ui/button"
import type { DataTableProps } from "@templates/ui/data-table"
import { DrawerContent, Sheet } from "@templates/ui/sheet"
import { ErrorState, LoadingState } from "@templates/ui/states"
import { toast } from "@templates/ui/toast"
import { ArrowUpRight, Pencil } from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useState } from "react"
import { loadRecordEditor } from "@/app/actions/quick-create"
import { CreationHost } from "./quick-create-context"

function Loading() {
  return <LoadingState layout="form" label="Loading form…" />
}
const CustomerForm = dynamic(() => import("./crm").then((m) => m.CustomerForm), {
  loading: Loading,
})
const ProductForm = dynamic(() => import("./inventory").then((m) => m.ProductForm), {
  loading: Loading,
})

type Form = Awaited<ReturnType<typeof loadRecordEditor>>
export type EditorKind = Exclude<Form["kind"], "denied">
type Props = Pick<DataTableProps, "columns" | "label"> & {
  orgId: string
  row: DataTableProps["rows"][number]
  editor?: EditorKind
  trigger: HTMLButtonElement
  close: () => void
}

/** Preview the same authorized projection as the table; fetch edit-only fields on demand. */
export function RecordDrawer({ orgId, row, columns, label, editor, trigger, close }: Props) {
  const [form, setForm] = useState<Form | "loading" | "error" | null>(null)
  const [saving, setSaving] = useState(false)
  const link = row.links?.[0]
  async function edit() {
    if (!editor) return
    setForm("loading")
    try {
      setForm(await loadRecordEditor(orgId, editor, row.id))
    } catch {
      setForm("error")
    }
  }

  function saved() {
    toast.success(editor === "product" ? "Product updated" : "Customer updated")
    close()
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <DrawerContent
        title={form ? "Edit " + editor : row.label}
        description={form ? row.label : label}
        className={form ? "max-w-2xl" : undefined}
        busy={saving}
        dismissOnOutsideClick={!form}
        returnFocus={() => trigger}
        footer={
          !form &&
          (link || editor) && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {link && (
                <Link
                  href={link.href}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium hover:bg-accent"
                >
                  {link.label} <ArrowUpRight className="size-4" />
                </Link>
              )}
              {editor && (
                <Button type="button" onClick={edit}>
                  <Pencil /> Edit {editor}
                </Button>
              )}
            </div>
          )
        }
      >
        {!form ? (
          <dl className="divide-y text-sm">
            {columns.map((col) => (
              <div
                key={col.key}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)] items-baseline gap-4 py-4 first:pt-0 [overflow-wrap:anywhere]"
              >
                <dt className="text-muted-foreground">{col.label}</dt>
                <dd className="min-w-0 justify-self-end text-right tabular-nums [&_.truncate]:whitespace-normal [&_a]:font-medium">
                  {row.cells[col.key] ?? "—"}
                </dd>
              </div>
            ))}
          </dl>
        ) : form === "loading" ? (
          <Loading />
        ) : form === "error" ? (
          <ErrorState
            title="Couldn’t load the form"
            description="Check your connection and try again."
            onRetry={edit}
          />
        ) : form.kind === "denied" ? (
          <ErrorState
            title="This record is no longer available to edit"
            description="Refresh the list to check your access."
          />
        ) : (
          <CreationHost.Provider value={{ orgId, close, created: saved, saving: setSaving }}>
            {form.kind === "customer" ? (
              <CustomerForm {...form.props} />
            ) : (
              <ProductForm {...form.props} />
            )}
          </CreationHost.Provider>
        )}
      </DrawerContent>
    </Sheet>
  )
}
