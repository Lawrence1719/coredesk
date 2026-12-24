"use client"

import { Button } from "@templates/ui/button"
import { DatePicker } from "@templates/ui/date-picker"
import { Select } from "@templates/ui/form"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

const input =
  "h-9 rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Filters live in the URL so a filtered view can be bookmarked or shared. */
export function AuditFilters({
  actions,
  actors,
}: {
  actions: string[]
  actors: { id: string; email: string }[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const active = ["q", "action", "actor", "from", "to"].some((k) => params.get(k))

  return (
    <form
      key={params.toString()}
      className="flex flex-wrap gap-2 [&>*]:min-w-0"
      onSubmit={(e) => {
        e.preventDefault()
        const p = new URLSearchParams()
        if (params.get("sort")) p.set("sort", params.get("sort") ?? "")
        for (const [k, v] of new FormData(e.currentTarget)) if (v) p.set(k, String(v))
        router.push(`${pathname}${p.size ? `?${p}` : ""}`)
      }}
    >
      <input
        name="q"
        type="search"
        aria-label="Search"
        placeholder="Search summary or email…"
        defaultValue={params.get("q") ?? ""}
        className={`${input} basis-full sm:basis-56 sm:grow`}
      />
      <Select
        name="action"
        aria-label="Action"
        className="flex-1 sm:flex-none"
        defaultValue={params.get("action") ?? ""}
      >
        <option value="">All actions</option>
        {actions.map((a) => (
          <option key={a}>{a}</option>
        ))}
      </Select>
      <Select
        name="actor"
        aria-label="Person"
        className="flex-1 sm:flex-none"
        defaultValue={params.get("actor") ?? ""}
      >
        <option value="">Everyone</option>
        {actors.map((a) => (
          <option key={a.id} value={a.id}>
            {a.email}
          </option>
        ))}
      </Select>
      <DatePicker
        name="from"
        placeholder="From"
        aria-label="From"
        defaultValue={params.get("from") ?? ""}
        className="w-44"
      />
      <DatePicker
        name="to"
        placeholder="To"
        aria-label="To"
        defaultValue={params.get("to") ?? ""}
        className="w-44"
      />
      <div className="flex gap-2">
        <Button>Filter</Button>
        {active && (
          <Button type="button" variant="quiet" onClick={() => router.push(pathname)}>
            Clear
          </Button>
        )}
      </div>
    </form>
  )
}
