export const RIGHTS = {
  "pos.read": "View registers and receipts",
  "pos.sell": "Sell and operate own shift",
  "pos.request": "Request refunds",
  "pos.approve": "Review refunds",
  "pos.execute": "Complete approved refunds",
  "pos.direct": "Refund without a matching rule",
  "inventory.read": "View levels and movements",
  "inventory.move": "Receive, issue and transfer stock",
  "inventory.request": "Count stock and request corrections",
  "inventory.approve": "Review count differences",
  "inventory.execute": "Apply approved counts",
  "inventory.direct": "Correct without a matching rule",
} as const
export type Right = keyof typeof RIGHTS
export type Assignment = {
  kind: "organization" | "branch" | "register" | "location"
  target: string
  rights: Right[]
}
export const JOBS: Record<string, Right[]> = {
  Cashier: ["pos.read", "pos.sell", "pos.request", "pos.execute"],
  "Shift supervisor": ["pos.read", "pos.approve"],
  "Stock clerk": ["inventory.read", "inventory.move", "inventory.request"],
  "Inventory controller": ["inventory.read", "inventory.approve"],
  "Refund operator": ["pos.read", "pos.execute"],
  "Count operator": ["inventory.read", "inventory.execute"],
}
export function validRights(rights: Right[]) {
  return (
    rights.length > 0 &&
    rights.every((r) => {
      const m = r.startsWith("pos.") ? "pos" : "inventory"
      return (
        rights.includes(`${m}.read`) && (!r.endsWith(".direct") || rights.includes(`${m}.request`))
      )
    })
  )
}
