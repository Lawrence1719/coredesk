import { StatusBadge, type StatusTone } from "@templates/ui/status-badge"

// Codes shared across modules have the same visual meaning. Keep labels in
// the domain definitions; override the tone where a code has a different meaning.
const tones: Record<string, StatusTone> = {
  pending: "waiting",
  submitted: "waiting",
  pending_approval: "waiting",
  awaiting_signoff: "waiting",
  expiring: "waiting",
  paused: "waiting",
  partial: "waiting",
  partially_received: "waiting",
  partially_paid: "waiting",
  rejected: "danger",
  declined: "danger",
  overdue: "danger",
  on_hold: "danger",
  no_show: "danger",
  cancelled: "stopped",
  void: "stopped",
  lost: "stopped",
  expired: "stopped",
  closed: "stopped",
  refunded: "stopped",
  active: "success",
  completed: "success",
  done: "success",
  paid: "success",
  accepted: "success",
  fulfilled: "success",
  approved: "success",
  ordered: "success",
  received: "success",
  won: "success",
  published: "success",
  lead: "active",
  open: "active",
  upcoming: "active",
  confirmed: "active",
  sent: "active",
  in_progress: "active",
  released: "active",
  partly_refunded: "waiting",
}

export function BusinessStatus({
  status,
  children,
  tone,
}: {
  status: string
  children?: string
  tone?: StatusTone
}) {
  return (
    <StatusBadge tone={tone ?? (Object.hasOwn(tones, status) ? tones[status] : "neutral")}>
      {children ?? status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ")}
    </StatusBadge>
  )
}
