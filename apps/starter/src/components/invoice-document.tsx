import { type InvoiceState, STATE_LABELS } from "@templates/invoicing/definitions"
import { BusinessStatus } from "@/components/business-status"

export { formatDay } from "@/lib/documents"

export function StateBadge({ state }: { state: InvoiceState }) {
  return <BusinessStatus status={state}>{STATE_LABELS[state]}</BusinessStatus>
}
