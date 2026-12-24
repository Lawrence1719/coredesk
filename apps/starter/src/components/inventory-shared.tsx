import { type StockStatus, stockStatus } from "@templates/inventory/definitions"
import { cn } from "@templates/ui/cn"
import Link from "next/link"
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

const TABS = [
  { href: "/inventory", label: "Products" },
  { href: "/inventory/locations", label: "Locations" },
  { href: "/inventory/movements", label: "Movements" },
] as const

/** Section tabs shared by the inventory pages. */
export function InventoryTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Inventory" className="flex gap-1 border-b text-sm lg:hidden">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={current === t.href ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2",
            current === t.href
              ? "border-foreground font-medium"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
