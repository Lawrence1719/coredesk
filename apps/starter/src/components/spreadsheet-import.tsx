"use client"

import { Button } from "@templates/ui/button"
import { confirm } from "@templates/ui/confirm"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { FileUp, Upload } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, useState } from "react"
import { commitSpreadsheet, previewSpreadsheet } from "@/app/actions/spreadsheet"
import { type ImportKind, type ImportReview, type ImportRow, sheets } from "@/lib/spreadsheet"

const routes = {
  customers: "/customers/export",
  products: "/inventory/export",
  catalog: "/pos/catalog/export",
}

export function SpreadsheetImport({ kind, orgId }: { kind: ImportKind; orgId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<"review" | "save" | null>(null)
  const [error, setError] = useState("")
  const [fileName, setFileName] = useState("")
  const [review, setReview] = useState<ImportReview[]>([])
  const requestId = useRef("")
  const [saved, setSaved] = useState(false)
  const rows = useRef<ImportRow[]>([])
  const input = useRef<HTMLInputElement>(null)
  const spec = sheets[kind]
  const problems = review.filter((row) => row.error).length
  const count = review.length
  const busy = pending !== null
  function reset() {
    setError("")
    setReview([])
    setSaved(false)
    setFileName("")
    rows.current = []
  }
  async function choose(file: File) {
    reset()
    requestId.current = crypto.randomUUID()
    setFileName(file.name)
    setPending("review")
    try {
      const { readSpreadsheet, SheetError } = await import("@/lib/read-spreadsheet")
      try {
        rows.current = await readSpreadsheet(file)
      } catch (e) {
        if (e instanceof SheetError) {
          setError(e.message)
          return
        }
        throw e
      }
      const result = await previewSpreadsheet({ kind, orgId, rows: rows.current })
      if ("error" in result) setError(result.error)
      if ("rows" in result) setReview(result.rows)
    } catch {
      setError("Couldn’t check this file. Try again or reload the page.")
    } finally {
      setPending(null)
    }
  }
  async function downloadReferences() {
    const { default: Papa } = await import("papaparse")
    const csv = Papa.unparse(
      [["Source row", "Name", "Reference"], ...review.map((r) => [r.line, r.name, r.detail])],
      { escapeFormulae: true },
    )
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }))
    link.download = kind + "-references.csv"
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function save() {
    if (busy || !count || problems) return
    if (
      !(await confirm({
        title: `Import ${count} ${count === 1 ? "record" : "records"}?`,
        description: "This adds new records to the active business. Existing records won’t change.",
        confirmLabel: "Import records",
      }))
    )
      return
    setPending("save")
    setError("")
    try {
      const result = await commitSpreadsheet({
        orgId,
        kind,
        rows: rows.current,
        requestId: requestId.current,
      })
      if ("error" in result) {
        setError(result.error)
        setReview([])
        return
      }
      if ("rows" in result) {
        setReview(result.rows)
        return
      }
      toast.success(`Imported ${result.created} ${result.created === 1 ? "record" : "records"}`)
      if (result.assigned) {
        setReview(result.assigned)
        setSaved(true)
      } else {
        setOpen(false)
        reset()
      }
      router.refresh()
    } catch {
      setError(
        "Couldn’t confirm the result. Retry this import to check it without adding duplicates.",
      )
    } finally {
      setPending(null)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next)
          if (!next) reset()
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="ghost">
          <Upload aria-hidden />
          Import
        </Button>
      </DialogTrigger>
      <ModalContent
        title={"Import " + spec.label}
        icon={<FileUp />}
        description="Add new records from a CSV or Excel file."
        busy={busy}
        className="max-w-2xl"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                reset()
                setOpen(false)
              }}
            >
              {saved ? "Done" : "Cancel"}
            </Button>
            {saved && (
              <Button type="button" onClick={downloadReferences}>
                Download references
              </Button>
            )}
            {!saved && (
              <Button type="button" disabled={busy || !count || problems > 0} onClick={save}>
                {pending === "save"
                  ? "Importing…"
                  : count && !problems
                    ? `Import ${count} ${count === 1 ? "record" : "records"}`
                    : "Import"}
              </Button>
            )}
          </div>
        }
      >
        <div className="grid min-w-0 gap-4 text-sm">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium">Download template</span>
              <a
                className="font-medium text-primary underline underline-offset-4"
                download
                href={routes[kind] + "?template=1&format=xlsx"}
              >
                Excel
              </a>
              <a
                className="font-medium text-primary underline underline-offset-4"
                download
                href={routes[kind] + "?template=1"}
              >
                CSV
              </a>
            </div>
            <p>Required standard columns: {spec.required.join(", ")}.</p>
            <p className="text-muted-foreground">
              Download a fresh template for any custom fields. Enter dates as YYYY-MM-DD text.
            </p>
            <p className="text-muted-foreground">{spec.hint}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
            <input
              className="hidden"
              type="file"
              accept=".xlsx,.csv"
              ref={input}
              aria-label="Import file"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ""
                if (file) void choose(file)
              }}
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => input.current?.click()}
              disabled={busy}
            >
              {fileName ? "Change file" : "Choose file"}
            </Button>
            <div className="min-w-0 flex-1 basis-44">
              {fileName && (
                <p className="truncate font-medium" title={fileName}>
                  {fileName}
                </p>
              )}
              <p className="text-xs text-muted-foreground">One sheet · 250 rows max · 512 KB</p>
            </div>
          </div>
          {pending === "review" && <p role="status">Checking rows…</p>}
          {error && (
            <p role="alert" className="text-danger [overflow-wrap:anywhere]">
              {error}
            </p>
          )}
          {count > 0 && (
            <div className="grid min-w-0 gap-2">
              <p role="status" className={problems ? "font-medium text-danger" : "font-medium"}>
                {saved
                  ? "Imported · assigned references by source row"
                  : problems
                    ? `${problems} ${problems === 1 ? "row needs" : "rows need"} attention out of ${count}. Fix the file and choose it again. Nothing was imported.`
                    : `${count} ${count === 1 ? "row" : "rows"} ready to import`}
              </p>
              <div className="max-h-[34dvh] overflow-auto rounded-lg border">
                <table className="w-full table-fixed text-left text-sm [overflow-wrap:anywhere]">
                  <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="w-12 p-2 font-medium">Row</th>
                      <th className="w-2/5 p-2 font-medium">Name</th>
                      <th className="p-2 font-medium">
                        {saved ? "Reference" : problems ? "Review" : "Details"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {review.map((row) => (
                      <tr key={row.line} className="align-top">
                        <td className="p-2 tabular-nums text-muted-foreground">{row.line}</td>
                        <td className="p-2">{row.name}</td>
                        <td className="p-2">
                          {row.error ? (
                            <span className="text-danger">{row.error}</span>
                          ) : (
                            row.detail
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </ModalContent>
    </Dialog>
  )
}
