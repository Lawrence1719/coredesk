import { Check, CircleDashed, CircleDot, Clock3, OctagonAlert, X } from "lucide-react"
import { cn } from "./cn"

const tones = {
  neutral: [CircleDashed, "bg-muted text-muted-foreground"],
  active: [CircleDot, "bg-chart-1/10 text-foreground [&>svg]:text-chart-1"],
  waiting: [Clock3, "bg-warning/15 text-warning-foreground"],
  success: [Check, "bg-success/10 text-foreground [&>svg]:text-success"],
  danger: [OctagonAlert, "bg-danger/10 text-foreground [&>svg]:text-danger"],
  stopped: [X, "bg-muted text-muted-foreground"],
} as const

export type StatusTone = keyof typeof tones

/** Keep the domain label visible. Tone is supplementary, never the only signal. */
export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: StatusTone
  children: string
}) {
  const [Icon, style] = tones[tone]
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 align-middle text-xs font-medium tracking-normal",
        style,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2.25} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  )
}
