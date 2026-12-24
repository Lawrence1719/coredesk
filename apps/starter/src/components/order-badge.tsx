import { type OrderStatus, STATUS_LABELS } from "@templates/orders/definitions"
import { BusinessStatus } from "@/components/business-status"

export function OrderBadge({ status, due }: { status: OrderStatus; due?: boolean }) {
  if (status === "confirmed" && due)
    return (
      <BusinessStatus status={status} tone="danger">
        Due to ship
      </BusinessStatus>
    )
  return <BusinessStatus status={status}>{STATUS_LABELS[status]}</BusinessStatus>
}
