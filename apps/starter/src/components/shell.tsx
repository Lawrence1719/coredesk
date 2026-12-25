"use client"

import { AppShell, type RecordSearch } from "@templates/shell"
import { type ComponentProps, useMemo } from "react"

import { nav } from "@/config/nav"
import { searchCategories } from "@/config/search"

/** Binds the app's nav and search provider to the reusable shell. */
export function Shell({
  memberId,
  ...props
}: Omit<ComponentProps<typeof AppShell>, "nav" | "recordSearch"> & { memberId: string }) {
  const recordSearch = useMemo<RecordSearch>(
    () => ({
      scope: JSON.stringify([memberId, props.allowed]),
      categories: searchCategories(props.allowed),
      async find(q, category, page, signal) {
        const response = await fetch("/api/search", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memberId, q, category, page }),
          signal,
        })
        if (!response.ok) throw new Error("Search unavailable")
        return response.json()
      },
    }),
    [memberId, props.allowed],
  )
  return <AppShell preferenceScope={memberId} nav={nav} recordSearch={recordSearch} {...props} />
}
