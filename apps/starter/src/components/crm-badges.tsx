import {
  type CustomerStatus,
  type DealStage,
  STAGE_LABELS,
  STATUS_LABELS,
} from "@templates/crm/definitions"
import { BusinessStatus } from "@/components/business-status"

export function StatusBadge({ status }: { status: CustomerStatus }) {
  return <BusinessStatus status={status}>{STATUS_LABELS[status]}</BusinessStatus>
}

export function StageBadge({ stage }: { stage: DealStage }) {
  return <BusinessStatus status={stage}>{STAGE_LABELS[stage]}</BusinessStatus>
}

export function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return null
  return (
    <span className="flex flex-wrap gap-1">
      {tags.map((t) => (
        <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {t}
        </span>
      ))}
    </span>
  )
}

const dayFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
/** Formats a YYYY-MM-DD date column without shifting it by the viewer's timezone. */
export const formatDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`))
