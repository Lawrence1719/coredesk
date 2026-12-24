"use client"

import { type ComputedMetric, formatValue } from "@templates/reports"
import { TrendChart } from "@templates/reports/widgets"
import { cn } from "@templates/ui/cn"
import { ChartNoAxesCombined, ChevronDown } from "lucide-react"
import { useState } from "react"

export function DeskReports({ metrics }: { metrics: ComputedMetric[] }) {
  const [selected, setSelected] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? metrics : metrics.slice(0, 5)
  const trend =
    visible.find((m) => m.id === selected) ?? visible.find((m) => m.value > 0) ?? visible[0]
  if (!trend) return null
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="min-w-0 overflow-x-auto rounded-xl border">
        <table className="w-full text-right text-sm tabular-nums">
          <caption className="sr-only">Choose a metric to see its daily trend</caption>
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 text-left font-medium">
                Metric
              </th>
              <th scope="col" className="px-2 font-medium">
                Previous
              </th>
              <th scope="col" className="pr-4 pl-2 font-medium">
                Current
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((m) => (
              <tr
                key={m.id}
                className={cn("border-t", m.id === trend.id && "bg-[var(--chart-1)]/5")}
              >
                <th scope="row" className="text-left font-normal">
                  <button
                    type="button"
                    aria-pressed={m.id === trend.id}
                    aria-label={"Show daily trend for " + m.label}
                    onClick={() => setSelected(m.id)}
                    className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-2 py-2 text-left sm:px-4 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2"
                  >
                    <ChartNoAxesCombined
                      aria-hidden
                      className={cn(
                        "hidden size-4 shrink-0 text-muted-foreground min-[370px]:block",
                        m.id === trend.id && "text-[var(--chart-1)]",
                      )}
                    />
                    {m.label}
                  </button>
                </th>
                <td className="px-2 text-muted-foreground">
                  {m.previous === null ? "—" : formatValue(m.previous, m.format)}
                </td>
                <td className="pr-4 pl-2 font-semibold">{formatValue(m.value, m.format)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {metrics.length > 5 && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="flex w-full cursor-pointer items-center justify-center gap-1.5 border-t py-3 text-sm font-medium hover:bg-accent"
          >
            {expanded ? "Show fewer metrics" : "Show all " + metrics.length + " metrics"}
            <ChevronDown aria-hidden className={cn("size-4", expanded && "rotate-180")} />
          </button>
        )}
      </div>
      <div aria-live="polite" className="min-w-0">
        <TrendChart metric={trend} />
      </div>
    </div>
  )
}
