import { requirePermission } from "@templates/auth/guards"
import { formatMoney, listBoms, productionOptions } from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

export const metadata: Metadata = { title: "Recipes" }

const LABEL = {
  buy: "Bought",
  make_to_stock: "Made ahead",
  make_to_order: "Made to order",
} as const

export default async function RecipesPage() {
  const { orgId } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const [rows, options] = await Promise.all([listBoms(orgId), productionOptions(orgId)])
  const without = options.materials.filter((m) => !rows.some((r) => r.product.id === m.id))
  return (
    <>
      <PageHeader
        title="Recipes"
        description="What goes into each product you make, and the work it takes. A unit's cost rolls up from these."
      />
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">
            No products are made yet. Add a recipe to one below.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Product</th>
                <th className="px-4 py-2 font-medium">Recipe</th>
                <th className="px-4 py-2 text-right font-medium">Cost to make</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.product.id}>
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/production/recipes/${r.product.id}`}
                      className="font-medium hover:underline"
                    >
                      {r.product.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {r.product.sku} · {LABEL[r.product.replenishment]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    {r.bom ? (
                      `v${r.bom.version} · ${r.components} material${r.components === 1 ? "" : "s"}`
                    ) : (
                      <span className="text-danger">No recipe yet</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.cost
                      ? `${formatMoney(Math.round(r.cost.total), r.product.currency)} / ${r.product.unit}`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {without.length > 0 && (
        <Card className="grid gap-2 p-5 text-sm">
          <h2 className="font-semibold">Add a recipe to another product</h2>
          <div className="flex flex-wrap gap-1.5">
            {without.map((p) => (
              <Link
                key={p.id}
                href={`/production/recipes/${p.id}`}
                className="rounded-full border px-2.5 py-1 text-xs hover:bg-accent"
              >
                {p.name}
              </Link>
            ))}
          </div>
        </Card>
      )}
    </>
  )
}
