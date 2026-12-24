"use client"

import { type RecordPanels, RecordTabs } from "@templates/ui/record-tabs"
import { useSearchParams } from "next/navigation"

/** Native history keeps local form state, the current query and Back/Forward behavior. */
export function RecordSections({ panels }: { panels: RecordPanels }) {
  const params = useSearchParams()
  return (
    <RecordTabs
      panels={panels}
      value={params.get("tab")}
      onChange={(key) => {
        const url = new URL(window.location.href)
        url.hash = ""
        if (key === "overview") url.searchParams.delete("tab")
        else url.searchParams.set("tab", key)
        window.history.pushState(null, "", url)
      }}
    />
  )
}
