"use client"
import { DataTable, type DataTableProps, type TableQuery } from "@coredesk/ui/data-table"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useState, useTransition } from "react"
import { CameraScan } from "@/components/camera-scan"
import { type EditorKind, RecordDrawer } from "./record-drawer"

type Props = Omit<
  DataTableProps,
  "onPreview" | "pending" | "query" | "onQuery" | "onRefresh" | "preferenceKey"
> & { scope: string; editor?: EditorKind; scanProducts?: boolean }

/** Navigation belongs to the app. No module-specific routes or permissions in the shared UI. */
export function RecordTable(props: Props) {
  const params = useSearchParams()
  return (
    <ScopedTable key={JSON.stringify([props.scope, params.toString(), props.editor])} {...props} />
  )
}

function ScopedTable({ scope, editor, scanProducts, ...props }: Props) {
  const [preview, setPreview] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null)
  const row = preview && props.rows.find((r) => r.id === preview.id)
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const [pending, start] = useTransition()
  function navigate(patch: TableQuery) {
    const next = new URLSearchParams(params)
    next.delete("page")
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === "" || (key === "page" && value === 1)) next.delete(key)
      else next.set(key, String(value))
    }
    start(() => router.push(next.size ? path + "?" + next : path, { scroll: false }))
  }
  return (
    <>
      <DataTable
        onPreview={(id, trigger) => setPreview({ id, trigger })}
        {...props}
        key={JSON.stringify([
          props.actions?.map((action) => action.label),
          props.rows.map((row) => row.id),
        ])}
        searchAction={
          scanProducts && (
            <CameraScan
              kind="product"
              disabled={pending}
              className="h-8 px-2.5"
              onScan={(q) => navigate({ q })}
            />
          )
        }
        preferenceKey={path}
        query={Object.fromEntries(Array.from(params.keys(), (key) => [key, params.get(key) ?? ""]))}
        onQuery={navigate}
        pending={pending}
        onRefresh={() => start(() => router.refresh())}
      />
      {preview && row && (
        <RecordDrawer
          key={row.id}
          orgId={scope}
          row={row}
          columns={props.columns}
          label={props.label}
          editor={editor}
          trigger={preview.trigger}
          close={() => setPreview(null)}
        />
      )}
    </>
  )
}
