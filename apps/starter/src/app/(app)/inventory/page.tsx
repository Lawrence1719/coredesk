import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  formatQuantity,
  inventorySummary,
  listProducts,
  productCategories,
  productFilterSchema,
  reorderList,
  stockStatus,
  suggestedOrder,
} from "@templates/inventory"
import { Card, PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { ExportMenu } from "@templates/ui/export-menu"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { changeProductStatusesAction } from "@/app/actions/inventory"
import { InventoryTabs, StockBadge } from "@/components/inventory-shared"
import { QuickCreate } from "@/components/quick-create"
import { RecordTable } from "@/components/record-table"
import { SpreadsheetImport } from "@/components/spreadsheet-import"

import { productImages } from "@/lib/product-media"

export const metadata: Metadata = { title: "Inventory" }

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const { orgId, user } = await requirePermission({ inventory: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const filter = productFilterSchema.parse(raw)
  const [{ rows, total, page, pageSize }, summary, categories, canManage, reorder] =
    await Promise.all([
      listProducts({ orgId, user }, filter),
      inventorySummary({ orgId, user }),
      productCategories({ orgId, user }),
      can({ inventory: ["manage"] }),
      filter.stock === "low" ? reorderList({ orgId, user }) : Promise.resolve([]),
    ])
  const images = await productImages(
    orgId,
    rows.map((p) => p.id),
  )
  const qs = (patch: Record<string, string | number | undefined>, base = "/inventory") => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (
        v !== undefined &&
        v !== "" &&
        !(k === "page" && v === 1) &&
        !(k === "status" && v === "active")
      )
        p.set(k, String(v))
    const s = p.toString()
    return `${base}${s ? `?${s}` : ""}`
  }

  const exportUrl = qs({ page: undefined }, "/inventory/export")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Inventory"
        description="What you stock, where it is and how much is left."
        actions={
          <div className="flex flex-wrap gap-2">
            {canManage && <SpreadsheetImport key={orgId} orgId={orgId} kind="products" />}
            <ExportMenu href={exportUrl} />
            {canManage && <QuickCreate key={orgId} orgId={orgId} kind="product" />}
          </div>
        }
      />
      <InventoryTabs current="/inventory" />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          {
            label: "Products",
            value: String(summary.products),
            href: qs({ stock: undefined, page: undefined }),
          },
          {
            label: "Stock value at cost",
            value: summary.value.map((v) => formatMoney(v.cents, v.currency)).join(" + ") || "—",
          },
          {
            label: "Low stock",
            value: String(summary.low),
            href: qs({ stock: "low", page: undefined }),
            warn: summary.low > 0,
          },
          {
            label: "Out of stock",
            value: String(summary.out),
            href: qs({ stock: "out", page: undefined }),
            danger: summary.out > 0,
          },
        ].map((s) => {
          const body = (
            <>
              <dt className={cn("text-xs text-muted-foreground", s.danger && "text-danger")}>
                {s.label}
              </dt>
              <dd className="mt-1 truncate text-xl font-semibold tabular-nums">{s.value}</dd>
            </>
          )
          return s.href ? (
            <Link
              key={s.label}
              href={s.href}
              className="rounded-xl border px-4 py-3 hover:bg-muted/50"
            >
              {body}
            </Link>
          ) : (
            <div key={s.label} className="rounded-xl border px-4 py-3">
              {body}
            </div>
          )
        })}
      </dl>

      {filter.stock === "low" && reorder.length > 0 && (
        <Card className="grid gap-2 p-4 text-sm">
          <p className="font-medium">To reorder</p>
          <ul className="grid gap-1 text-muted-foreground">
            {reorder.map((r) => (
              <li key={r.id}>
                <Link href={`/inventory/${r.id}`} className="text-foreground hover:underline">
                  {r.name}
                </Link>{" "}
                · {formatQuantity(r.onHandMilli, r.unit)} left · order{" "}
                {formatQuantity(
                  suggestedOrder(r.onHandMilli, r.reorderPointMilli, r.reorderQtyMilli),
                  r.unit,
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <RecordTable
        scope={orgId}
        editor={canManage ? "product" : undefined}
        label="Products"
        exportUrl={exportUrl}
        page={page}
        pageSize={pageSize}
        total={total}
        search="Name, SKU or barcode…"
        filters={[
          ...(categories.length
            ? [
                {
                  key: "category",
                  label: "All categories",
                  options: categories.map((value) => ({ value, label: value })),
                },
              ]
            : []),
          {
            key: "stock",
            label: "Any stock level",
            options: [
              { value: "low", label: "Low" },
              { value: "out", label: "Out of stock" },
            ],
          },
          { key: "status", label: "Active", options: [{ value: "archived", label: "Archived" }] },
        ]}
        actions={
          canManage
            ? [
                {
                  label: filter.status === "archived" ? "Restore" : "Archive",
                  description:
                    filter.status === "archived"
                      ? "These products will be available again."
                      : "These products will leave the active catalog. Their stock and history are kept.",
                  danger: filter.status !== "archived",
                  run: changeProductStatusesAction.bind(null, orgId, filter.status !== "archived"),
                },
              ]
            : []
        }
        empty="No products in this view."
        emptyDescription={
          canManage ? "Add a product to start tracking stock and prices." : undefined
        }
        columns={[
          { key: "name", label: "Product", sortable: true },
          { key: "category", label: "Category", sortable: true, secondary: true },
          { key: "quantity", label: "On hand", sortable: true, numeric: true },
          { key: "price", label: "Price", sortable: true, numeric: true, secondary: true },
          { key: "stock", label: "Stock", secondary: true },
        ]}
        rows={rows.map((p) => {
          const imageId = images.get(p.id)
          return {
            id: p.id,
            label: p.name,
            links: [
              { label: "Open record", href: `/inventory/${p.id}` },
              ...(canManage
                ? [{ label: "Edit on full page", href: `/inventory/${p.id}/edit` }]
                : []),
            ],
            cells: {
              name: (
                <div className="flex items-center gap-3">
                  {imageId && (
                    <img
                      loading="lazy"
                      className="size-10 shrink-0 rounded-md border object-contain"
                      src={`/api/files/${imageId}?inline=1`}
                      alt=""
                    />
                  )}
                  <div className="min-w-0">
                    <Link href={`/inventory/${p.id}`} className="font-medium hover:underline">
                      {p.name}
                    </Link>
                    <p className="font-mono text-xs text-muted-foreground">{p.sku}</p>
                  </div>
                </div>
              ),
              category: <div className="text-muted-foreground">{p.category ?? "—"}</div>,
              quantity: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {formatQuantity(p.onHandMilli, p.unit)}
                </div>
              ),
              price: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {formatMoney(p.priceCents, p.currency)}
                </div>
              ),
              stock: (
                <div>
                  {stockStatus(p.onHandMilli, p.reorderPointMilli) === "ok" ? (
                    <span className="text-xs text-muted-foreground">In stock</span>
                  ) : (
                    <StockBadge onHand={p.onHandMilli} reorderPoint={p.reorderPointMilli} />
                  )}
                </div>
              ),
            },
          }
        })}
      />
    </div>
  )
}
