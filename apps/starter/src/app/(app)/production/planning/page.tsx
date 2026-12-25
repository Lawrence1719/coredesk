import { can, requirePermission } from "@templates/auth/guards"
import { formatQuantity, materialsPlan } from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { PlanningActions } from "@/components/production"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Material planning" }

export default async function PlanningPage() {
  const { orgId, user } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const [plan, canManage, canRequest, f] = await Promise.all([
    materialsPlan(orgId, { user }),
    can({ production: ["manage"] }),
    can({ purchase: ["request"] }),
    currentFeatures(),
  ])
  const short = plan.filter((p) => p.shortageMilli > 0)
  const hasBought = canRequest && f.modules.purchasing && short.some((p) => p.toRequestMilli > 0)
  const hasMade = short.some((p) => p.replenishment !== "buy" && p.hasBom)
  const columns = [
    { label: "Needed", key: "needMilli", showZero: true },
    { label: "On hand", key: "onHandMilli", showZero: true },
    { label: "Incoming", key: "incomingMilli" },
    { label: "Short", key: "shortageMilli" },
    { label: "Requested", key: "requestedMilli" },
    { label: "To request", key: "toRequestMilli" },
  ] as const
  const visible = f.modules.purchasing ? columns : columns.slice(0, 4)
  return (
    <>
      <PageHeader
        title="Material planning"
        description={
          f.modules.purchasing
            ? "Open requests reduce what’s left to request. Only orders and production count as incoming."
            : "Compare material needs with stock on hand and incoming supply."
        }
        actions={
          canManage &&
          (hasBought || hasMade) && <PlanningActions hasBought={hasBought} hasMade={hasMade} />
        }
      />
      <Card className="overflow-x-auto p-0">
        {plan.length === 0 ? (
          <EmptyState title="No open work orders need materials." />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground max-md:sr-only">
              <tr>
                <th className="px-4 py-2 font-medium">Material</th>
                {visible.map(({ label }) => (
                  <th key={label} className="whitespace-nowrap px-4 py-2 text-right font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y max-md:block">
              {plan.map((p) => {
                const quantities = { ...p, incomingMilli: p.onOrderMilli + p.inProductionMilli }
                return (
                  <tr
                    key={p.productId}
                    className="max-md:grid max-md:grid-cols-3 max-md:gap-4 max-md:p-4"
                  >
                    <th
                      scope="row"
                      className="col-span-full min-w-40 text-left font-medium wrap-anywhere md:px-4 md:py-2.5"
                    >
                      {p.name}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {p.replenishment === "buy" ? "Bought" : "Made"} · for{" "}
                        {p.workOrders.join(", ")}
                      </span>
                    </th>
                    {visible.map((column) => {
                      const { key, label } = column
                      const qty = quantities[key]
                      return (
                        <td
                          key={label}
                          className={`tabular-nums max-md:wrap-anywhere md:whitespace-nowrap md:px-4 md:py-2.5 md:text-right ${key === "shortageMilli" && qty > 0 ? "font-medium text-danger" : key === "toRequestMilli" ? "font-medium" : ""}`}
                        >
                          <span
                            aria-hidden="true"
                            className="block text-xs font-normal text-muted-foreground md:hidden"
                          >
                            {label}
                          </span>
                          {qty || "showZero" in column ? formatQuantity(qty, p.unit) : "—"}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
