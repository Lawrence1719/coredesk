import { can, requirePermission } from "@templates/auth/guards"
import { formatMoney, formatQuantity, getBom, productionOptions } from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ArchiveRecipe, RecipeEditor } from "@/components/production"
import { RecordDetail } from "@/components/record-detail"
import { RecordReference } from "@/components/record-reference"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Recipe" }

export default async function RecipePage({ params }: PageProps<"/production/recipes/[productId]">) {
  const { productId } = await params
  const { orgId } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const r = await getBom(orgId, productId)
  if (!r) notFound()
  const [canManage, canWrite, options, f] = await Promise.all([
    can({ production: ["manage"] }),
    can({ production: ["write"] }),
    productionOptions(orgId),
    currentFeatures(),
  ])
  const canCost = await can({ production: ["cost"] })
  const p = r.product
  const money = (c: number) => formatMoney(Math.round(c), p.currency)
  return (
    <>
      <Link href="/production/recipes" className="text-sm text-muted-foreground hover:underline">
        ← Recipes
      </Link>
      <RecordReference code={r.active?.businessRef} />
      <PageHeader
        title={`${p.name} recipe`}
        description={
          r.active
            ? `Version ${r.active.version} · one batch makes ${formatQuantity(r.active.outputQtyMilli, p.unit)}`
            : "No recipe yet"
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {r.active && canWrite && (
              <Link
                href={`/production/work-orders/new?product=${p.id}`}
                className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
              >
                Make some
              </Link>
            )}
            {r.active && canManage && <ArchiveRecipe productId={p.id} />}
          </div>
        }
      />
      <RecordDetail
        type="recipe"
        id={productId}
        events={r.versions.map((v) => ({
          id: v.id,
          at: v.createdAt,
          label: "Version " + v.version + " created" + (v.active ? " · In use" : ""),
          by: v.byName,
        }))}
      >
        {canCost && r.active && !r.cost && (
          <p className="text-sm text-danger">
            Cost unavailable. Check that all materials and subassemblies use the product currency (
            {p.currency}) and that the recipe is complete.
          </p>
        )}
        {canCost && r.cost && (
          <Card className="grid gap-3 p-5">
            <h2 className="text-sm font-semibold">Cost to make one {p.unit}</h2>
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {[
                ["Materials", r.cost.materials],
                ["Labour", r.cost.labour],
                ["Overhead", r.cost.overhead],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="font-semibold tabular-nums">{money(v as number)}</p>
                </div>
              ))}
              <div className="rounded-lg border border-primary/40 p-3">
                <p className="text-xs text-muted-foreground">Total</p>
                <p className="font-semibold tabular-nums">{money(r.cost.total)}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Costing:{" "}
              {f.production.costing === "materials"
                ? "materials only"
                : f.production.costing === "materials_labour"
                  ? "materials and labour"
                  : `materials, labour and ${f.production.overheadPercent}% overhead`}{" "}
              (Settings → Features). Selling price {money(p.priceCents)}.
            </p>
          </Card>
        )}
        <Card className="grid gap-4 p-5">
          <h2 className="font-semibold">{r.active ? "Change the recipe" : "Add a recipe"}</h2>
          {canManage ? (
            <RecipeEditor
              productId={p.id}
              unit={p.unit}
              materials={options.materials}
              initial={{
                outputQty: r.active ? String(r.active.outputQtyMilli / 1000) : "1",
                notes: r.active?.notes ?? "",
                components: r.components.map((c) => ({
                  componentId: c.componentId,
                  quantity: String(c.quantityMilli / 1000),
                  scrapPercent: String(c.scrapPercent),
                })),
                operations: r.operations.map((o) => ({
                  name: o.name,
                  minutes: String(o.minutes),
                  labourRate: (o.labourRateCents / 100).toFixed(2),
                })),
              }}
            />
          ) : (
            <ul className="divide-y text-sm">
              {r.components.map((c) => (
                <li key={c.id} className="flex justify-between py-2">
                  <span>{c.name}</span>
                  <span className="tabular-nums">{formatQuantity(c.quantityMilli, c.unit)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </RecordDetail>
    </>
  )
}
