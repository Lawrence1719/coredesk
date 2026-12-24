import "server-only"
import { can } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { scopedAccess } from "@templates/db/scope"
import type { ModuleKey } from "@templates/features"
import { type MoneySource, moneyFlow } from "@templates/ledger"
import type { DateRange } from "@templates/reports"
import type { Desk } from "./overviews/types"

const moneySources: [MoneySource, ModuleKey, Permissions][] = [
  ["pos", "pos", { pos: ["read"] }],
  ["invoice", "invoicing", { invoice: ["read"] }],
  ["booking", "bookings", { booking: ["read"] }],
  ["membership", "memberships", { membership: ["read"] }],
  ["expense", "expenses", { expense: ["read"] }],
  ["purchase", "payables", { payable: ["read"] }],
  ["payroll", "hr", { hr: ["manage"] }],
]

/** Shared source policy for the dashboard, finance report and downloads. */
export async function cashReport(desk: Desk, range: DateRange) {
  // Ledger entries lack a reliable site key. Never expose organization totals to scoped staff.
  if ((await scopedAccess(desk, "pos.read")).scoped) return null
  const { orgId, features } = desk
  const canSeeMoney = await can({ invoice: ["read"], pos: ["read"] })
  // Keep the existing dashboard permission threshold. Filter before aggregation,
  // not just in the chart: even currency names and totals can disclose data.
  const sources: MoneySource[] = []
  if (canSeeMoney) {
    const checks = await Promise.all(
      moneySources.map(async ([source, key, permission]) =>
        features.modules[key] && (await can(permission)) ? source : null,
      ),
    )
    sources.push(...checks.filter((source) => source !== null))
  } else if (features.modules.pos && (await can({ pos: ["read", "manage"] }))) {
    // A stand-alone till manager does not need invoice access.
    sources.push("pos")
  }

  if (!sources.length) return null
  const timeZone = features.business.timeZone
  const series = await moneyFlow(orgId, { days: range.days, timeZone, sources })
  return { series, sources, timeZone }
}
