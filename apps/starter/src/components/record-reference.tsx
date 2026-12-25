"use client"

import { toast } from "@templates/ui/toast"
import { Copy } from "lucide-react"

/** Legacy records may have no staff-facing code. Never fall back to their private ID. */
export function RecordReference({ code }: { code: string | null | undefined }) {
  if (!code) return null
  return (
    <button
      type="button"
      aria-label={"Copy " + code}
      title={"Copy " + code}
      className="inline-flex max-w-full items-center gap-1 rounded font-mono text-xs font-normal text-muted-foreground hover:text-foreground focus-visible:outline-ring print:text-current"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code)
          toast.success("Copied " + code)
        } catch {
          toast.error("Select the reference to copy it manually.")
        }
      }}
    >
      <span className="select-all [overflow-wrap:anywhere]">{code}</span>
      <Copy className="size-3 shrink-0 print:hidden" aria-hidden />
    </button>
  )
}
