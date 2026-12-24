import { Check, ChevronDown, Clock3, Minus, X } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "./cn"

export type WorkflowStep = {
  label: string
  state: "complete" | "current" | "waiting" | "upcoming" | "skipped" | "stopped" | "rejected"
  detail?: ReactNode
}
const states = {
  complete: [Check, "Completed", "bg-success/15 text-foreground"],
  current: [null, "Current", "bg-primary text-primary-foreground"],
  waiting: [Clock3, "Waiting", "bg-warning/20 text-warning-foreground"],
  upcoming: [null, "Upcoming", "border bg-background text-muted-foreground"],
  skipped: [Minus, "Skipped", "bg-muted text-muted-foreground"],
  stopped: [X, "Stopped", "bg-muted text-foreground"],
  rejected: [X, "Rejected", "bg-danger/15 text-foreground"],
} as const

/** A read-only progress indicator, not a way to change the document's state. */
export function WorkflowStepper({
  steps,
  label = "Workflow progress",
  vertical = false,
}: {
  steps: readonly WorkflowStep[]
  label?: string
  vertical?: boolean
}) {
  if (!steps.length) return null
  const position = steps.findIndex(
    (s) => s.state !== "complete" && s.state !== "upcoming" && s.state !== "skipped",
  )
  const current =
    position === -1 && steps.every((s) => s.state === "complete") ? steps.length - 1 : position
  const active = steps[current]
  const list = (stacked: boolean) => (
    <ol
      aria-label={label}
      className={cn("min-w-0", stacked ? "grid gap-3" : "flex items-start gap-2")}
    >
      {steps.map(({ label: stepLabel, state, detail }, index) => {
        const [Icon, description, style] = states[state]
        return (
          <li
            key={index + "-" + stepLabel}
            aria-current={index === current ? "step" : undefined}
            className={cn("relative flex min-w-0 items-start gap-2", !stacked && "not-last:flex-1")}
          >
            {index < steps.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  state === "complete" ? "bg-success/50" : "bg-border",
                  stacked
                    ? "absolute top-6 -bottom-3 left-[11px] w-px"
                    : "order-last mt-3 h-px min-w-2 flex-1",
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
                style,
              )}
            >
              {Icon ? <Icon className="size-3.5" strokeWidth={2.5} /> : index + 1}
            </span>
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <span
                className={cn(
                  "block text-pretty leading-6",
                  index === current
                    ? "font-semibold"
                    : (state === "upcoming" || state === "skipped") && "text-muted-foreground",
                )}
              >
                <span className="sr-only">{description}: </span>
                {stepLabel}
              </span>
              {detail && <div className="text-sm text-muted-foreground">{detail}</div>}
            </div>
          </li>
        )
      })}
    </ol>
  )
  if (vertical || !active || steps.some((s) => s.detail != null)) return list(true)
  return (
    <div className="@container min-w-0">
      <div className="hidden @[42rem]:block">{list(false)}</div>
      <details className="group @[42rem]:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 text-muted-foreground tabular-nums">
            Step {current + 1} of {steps.length}
          </span>
          <span className="font-medium [overflow-wrap:anywhere]">{active.label}</span>
          <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="pt-1 pb-3">{list(true)}</div>
      </details>
    </div>
  )
}
