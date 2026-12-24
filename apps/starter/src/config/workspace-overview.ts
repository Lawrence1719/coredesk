import type { RangePreset } from "@templates/reports"

export const sections = ["summary", "work", "recent", "approvals", "trends"] as const
export type Section = (typeof sections)[number]
export type WorkspaceLayout = { order: Section[]; hidden: Section[]; range: RangePreset }
export const defaultLayout: WorkspaceLayout = { order: [...sections], hidden: [], range: "30d" }

export const workspaces = {
  inventory: {
    sources: ["/inventory"],
    description: "Stock levels across your available locations.",
    title: "Inventory overview",
    summary: "Stock levels",
    work: "Replenishment",
    recent: "Latest movements",
    approvals: "Stock approvals",
    trends: "Movement trends",
  },
  pos: {
    sources: ["/pos"],
    description: "Today’s sales and live registers.",
    title: "Point of sale overview",
    summary: "Sales today",
    work: "Registers",
    recent: "Latest receipts",
    approvals: "Refund approvals",
    trends: "Sales trends",
  },
  hr: {
    sources: ["/hr", "/hr/me", "/hr/time", "/hr/leave"],
    title: "HR overview",
    description: "Attendance, leave and recent time entries.",
    summary: "Attendance and leave",
    work: "Leave requests",
    recent: "Recent time entries",
    approvals: "Leave approvals",
    trends: "HR trends",
  },
  sales: {
    sources: ["/customers", "/deals", "/orders"],
    title: "Sales overview",
    description: "Open sales work and recent activity.",
    summary: "Sales pipeline",
    work: "Oldest open items",
    recent: "Recently added",
    approvals: "Approvals",
    trends: "Sales trends",
  },
  purchasing: {
    sources: ["/purchasing"],
    title: "Purchasing overview",
    description: "Requests, purchase orders and incoming deliveries.",
    summary: "Purchase pipeline",
    work: "Awaiting receipt",
    recent: "Latest requests",
    approvals: "Purchase approvals",
    trends: "Purchasing trends",
  },
  finance: {
    sources: ["/invoices", "/payables", "/expenses"],
    title: "Finance overview",
    description: "Current balances and recorded money in and out, by currency.",
    summary: "Outstanding items",
    work: "Oldest open items",
    recent: "Recently recorded",
    approvals: "Finance approvals",
    trends: "Finance trends",
  },
}
export type Workspace = keyof typeof workspaces

export function isWorkspace(key: unknown): key is Workspace {
  return typeof key === "string" && Object.hasOwn(workspaces, key)
}

export function layoutFor(layout: WorkspaceLayout, withApprovals: boolean): WorkspaceLayout {
  const order = layout.order.filter((id) => withApprovals || id !== "approvals")
  const hidden = layout.hidden.filter((id) => order.includes(id))
  return { order, hidden: hidden.length === order.length ? [] : hidden, range: layout.range }
}
