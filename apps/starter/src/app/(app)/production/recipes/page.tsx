import { can, requirePermission } from "@templates/auth/guards"
import { formatMoney, listBoms, productionOptions } from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { RecordTable } from "@/components/record-table"
import { calculatedPage, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Recipes" }

const LABEL = {
  buy: "Bought",
  make_to_stock: "Made ahead",
  make_to_order: "Made to order",
} as const

export default async function RecipesPage({ searchParams }: PageProps<"/production/recipes">) {
  const { orgId } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const canCost = await can({ production: ["cost"] })
  const [rows, options] = await Promise.all([listBoms(orgId), productionOptions(orgId)])
  const without = options.materials.filter((m) => !rows.some((r) => r.product.id === m.id))
  const { rows: visible, pagination } = calculatedPage(
    rows,
    tableParams(await searchParams),
    (r) => [r.product.name, r.product.sku, r.bom?.businessRef].join(" "),
    {
      name: (r) => r.product.name,
      version: (r) => r.bom?.version ?? 0,
      cost: (r) => (canCost ? (r.cost?.total ?? -1) : -1),
    },
  )
  return (
    <>
      <PageHeader
        title="Recipes"
        description="What goes into each product you make, and the work it takes. A unit's cost rolls up from these."
      />
      <RecordTable
        scope={orgId}
        label="Recipes"
        {...pagination}
        search="Product or SKU…"
        empty="No recipes yet."
        emptyDescription="Products with a recipe will appear here."
        columns={[
          { key: "name", label: "Product", sortable: true },
          { key: "version", label: "Recipe", sortable: true, secondary: true },
          { key: "cost", label: "Cost to make", sortable: true, numeric: true },
        ]}
        rows={visible.map((r) => {
          return {
            id: r.product.id,
            label: r.product.name,
            links: [{ label: "Open record", href: `/production/recipes/${r.product.id}` }],
            cells: {
              name: (
                <>
                  <Link
                    href={`/production/recipes/${r.product.id}`}
                    className="font-medium hover:underline"
                  >
                    {r.product.name}{" "}
                    {r.bom?.businessRef && (
                      <span className="block font-mono text-xs font-normal text-muted-foreground">
                        {r.bom?.businessRef}
                      </span>
                    )}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {r.product.sku} · {LABEL[r.product.replenishment]}
                  </span>
                </>
              ),
              version: (
                <>
                  {r.bom ? (
                    `v${r.bom.version} · ${r.components} material${r.components === 1 ? "" : "s"}`
                  ) : (
                    <span className="text-danger">No recipe yet</span>
                  )}
                </>
              ),
              cost: (
                <div className="text-right tabular-nums">
                  {canCost && r.cost
                    ? `${formatMoney(Math.round(r.cost.total), r.product.currency)} / ${r.product.unit}`
                    : "—"}
                </div>
              ),
            },
          }
        })}
      />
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
