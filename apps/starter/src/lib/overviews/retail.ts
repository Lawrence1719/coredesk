import "server-only"
import { can } from "@templates/auth/guards"
import {
  formatQuantity,
  inventorySummary,
  KIND_LABELS,
  listMovements,
  listProducts,
} from "@templates/inventory"
import { formatMoney, listRegisters, listSales, salesSummary } from "@templates/pos"
import { approvalWork } from "../dashboard"
import type { Desk, List, Panels, Stat } from "./types"

async function summary(key: "pos" | "inventory", desk: Desk): Promise<Stat[]> {
  if (key === "inventory") {
    const s = await inventorySummary(desk)
    return [
      { label: "Active products", value: String(s.products), href: "/inventory" },
      { label: "Low stock", value: String(s.low), href: "/inventory?stock=low" },
      { label: "Out of stock", value: String(s.out), href: "/inventory?stock=out" },
    ]
  }
  const s = await salesSummary(desk)
  const href = "/pos/sales?day=" + s.day
  return [
    { label: "Receipts", value: String(s.sales), href },
    { label: "Refunds", value: formatMoney(s.refundsCents, s.currency), href: "/pos" },
    { label: "Net sales", value: formatMoney(s.netCents, s.currency), href: "/pos" },
  ]
}

async function work(key: "pos" | "inventory", desk: Desk): Promise<List> {
  if (key === "inventory") {
    const [out, low] = await Promise.all([
      listProducts(desk, { stock: "out" }),
      listProducts(desk, { stock: "low" }),
    ])
    return {
      href: "/inventory",
      empty: "No products are low or out of stock.",
      rows: [...out.rows, ...low.rows].slice(0, 5).map((p) => ({
        id: p.id,
        title: p.name,
        detail: p.sku + " · " + p.unit,
        value: p.onHandMilli <= 0 ? "Out of stock" : formatQuantity(p.onHandMilli) + " left",
        href: "/inventory/" + p.id,
      })),
    }
  }
  const [registers, sell] = await Promise.all([listRegisters(desk), can({ pos: ["sell"] })])
  return {
    href: "/pos",
    empty: "No active registers are available.",
    rows: registers.slice(0, 5).map((r) => {
      const operate = sell && r.canOperate
      return {
        id: r.id,
        title: r.name,
        detail: r.shiftId ? "Shift open" : "Closed",
        value: operate ? (r.shiftId ? "Go to till" : "Open till") : "View only",
        href: operate ? "/pos/till/" + r.id : undefined,
      }
    }),
  }
}

async function recent(key: "pos" | "inventory", desk: Desk): Promise<List> {
  if (key === "inventory") {
    const { rows } = await listMovements(desk)
    return {
      href: "/inventory/movements",
      empty: "No stock movements yet.",
      rows: rows.slice(0, 5).map((m) => ({
        id: m.id,
        title: m.productName,
        detail: KIND_LABELS[m.kind] + " · " + m.locationName,
        value: (m.quantityMilli > 0 ? "+" : "") + formatQuantity(m.quantityMilli, m.unit),
        href: "/inventory/" + m.productId,
      })),
    }
  }
  const { rows } = await listSales(desk)
  return {
    href: "/pos/sales",
    empty: "No receipts yet.",
    rows: rows.slice(0, 5).map((s) => ({
      id: s.id,
      title: s.number,
      detail:
        s.registerName +
        (s.refundedCents
          ? s.refundedCents === s.totalCents
            ? " · Refunded"
            : " · Partial refund"
          : ""),
      value: formatMoney(s.totalCents, s.currency),
      href: "/pos/sales/" + s.id,
    })),
  }
}

export function retailPanels(key: "pos" | "inventory", desk: Desk): Panels {
  const action = key === "inventory" ? "/inventory/new" : "/pos/setup"
  return {
    summary: () => summary(key, desk),
    work: () => work(key, desk),
    recent: () => recent(key, desk),
    approvals: async () => approvalWork(desk, key),
    action: async () => (desk.allowed.includes(action) ? action : null),
  }
}
