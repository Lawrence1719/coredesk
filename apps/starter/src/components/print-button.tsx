"use client"

import { Button } from "@templates/ui/button"
import { FileDown, Printer } from "lucide-react"
import { useEffect, useState } from "react"
import type { BusinessDocument } from "@/lib/documents"

async function ready() {
  await Promise.all([
    document.fonts.ready,
    ...Array.from(document.images, (image) => image.decode().catch(() => {})),
  ])
}

export function DocumentControls({
  doc,
  autoPrint,
}: {
  doc: BusinessDocument
  autoPrint: boolean
}) {
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!autoPrint) return
    let active = true
    ready().then(() => {
      if (active) window.print()
    })
    return () => {
      active = false
    }
  }, [autoPrint])
  async function download() {
    setPending(true)
    setFailed(false)
    try {
      const { downloadDocument } = await import("@/lib/document-pdf")
      await downloadDocument(doc)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="mb-4 print:hidden">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="ghost"
          onClick={async () => {
            await ready()
            window.print()
          }}
        >
          <Printer /> Print
        </Button>
        <Button onClick={download} disabled={pending} aria-busy={pending}>
          <FileDown /> {pending ? "Preparing…" : "Download PDF"}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-danger">
          The PDF couldn’t be created. Retry or choose Print, then Save as PDF.
        </p>
      )}
    </div>
  )
}
