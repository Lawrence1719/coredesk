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
  const { orgId } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const [plan, canManage, canRequest, f] = await Promise.all([
    materialsPlan(orgId),
    can({ production: ["manage"] }),
    can({ purchase: ["request"] }),
    currentFeatures(),
  ])
  const short = plan.filter((p) => p.shortageMilli > 0)
  return (
    <>
      <PageHeader
        title="Material planning"
        description="What open work orders still need, against stock on hand, on order from suppliers, and being made."
      />
      {canManage && short.length > 0 && (
        <Card className="p-5">
          <PlanningActions
            canRequest={canRequest && f.modules.purchasing}
            hasBought={short.some((p) => p.replenishment === "buy")}
            hasMade={short.some((p) => p.replenishment !== "buy" && p.hasBom)}
          />
        </Card>
      )}
      <Card className="overflow-x-auto p-0">
        {plan.length === 0 ? (
          <EmptyState title="No open work orders need materials." />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Material</th>
                <th className="px-4 py-2 text-right font-medium">Needed</th>
                <th className="px-4 py-2 text-right font-medium">On hand</th>
                <th className="px-4 py-2 text-right font-medium">Coming</th>
                <th className="px-4 py-2 text-right font-medium">Short</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {plan.map((p) => (
                <tr key={p.productId}>
                  <td className="px-4 py-2.5">
                    <span className="font-medium">{p.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.replenishment === "buy" ? "Bought" : "Made"} · for{" "}
                      {p.workOrders.join(", ")}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatQuantity(p.needMilli, p.unit)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatQuantity(p.onHandMilli, p.unit)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatQuantity(p.onOrderMilli + p.inProductionMilli, p.unit)}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-medium tabular-nums ${p.shortageMilli > 0 ? "text-danger" : "text-muted-foreground"}`}
                  >
                    {p.shortageMilli > 0 ? formatQuantity(p.shortageMilli, p.unit) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
