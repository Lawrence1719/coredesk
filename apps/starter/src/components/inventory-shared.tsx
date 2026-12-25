import { type StockStatus, stockStatus } from "@templates/inventory/definitions"
import { BusinessStatus } from "@/components/business-status"

export function StockBadge({ onHand, reorderPoint }: { onHand: number; reorderPoint: number }) {
  const status: StockStatus = stockStatus(onHand, reorderPoint)
  if (status === "ok") return null
  return (
    <BusinessStatus status={status} tone={status === "out" ? "danger" : "waiting"}>
      {status === "out" ? "Out of stock" : "Low"}
    </BusinessStatus>
  )
}
