"use client"

import { Select } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { useTransition } from "react"

export function Filters({
  options,
  id,
  lanes,
  focus,
}: {
  options: { id: string; title: string }[]
  id: string
  lanes: string[]
  focus: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  function show(flow: string, role: string) {
    start(() =>
      router.replace("/workflows?" + new URLSearchParams({ flow, role }), { scroll: false }),
    )
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,19rem)_minmax(0,15rem)]" aria-busy={pending}>
      <div className="grid min-w-0 gap-1.5">
        <label htmlFor="process" className="text-sm font-medium">
          Workflow
        </label>
        <Select
          id="process"
          value={id}
          onChange={(e) => show(e.target.value, focus === "mine" ? "mine" : "all")}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.title}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid min-w-0 gap-1.5">
        <label htmlFor="focus" className="text-sm font-medium">
          Highlight
        </label>
        <Select id="focus" value={focus} onChange={(e) => show(id, e.target.value)}>
          <option value="all">All roles</option>
          <option value="mine">My access</option>
          {lanes.map((lane) => (
            <option key={lane} value={lane}>
              {lane}
            </option>
          ))}
        </Select>
      </div>
    </div>
  )
}
