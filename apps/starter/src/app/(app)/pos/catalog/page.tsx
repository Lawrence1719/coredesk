import { catalogPage } from "@coredesk/catalog"
import { formatMoney, getPosSettings } from "@coredesk/pos"
import { PageHeader } from "@coredesk/ui/card"
import { Plus } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { BusinessStatus } from "@/components/business-status"
import { CatalogControls } from "@/components/catalog-controls"
import { RecordTable } from "@/components/record-table"
import { requireModulePermission } from "@/lib/module-access"

export const metadata = { title: "Item catalog" }

export default async function CatalogPage({ searchParams }: PageProps<"/pos/catalog">) {
  const ctx = await requireModulePermission("pos", { pos: ["manage"] }).catch(() => notFound())
  const { currency } = await getPosSettings(ctx)
  const raw = await searchParams
  const param = (key: string) => (typeof raw[key] === "string" ? raw[key] : undefined)
  const { rows, total, page, pageSize } = await catalogPage(ctx, currency, {
    page: Number(param("page")) || 1,
    q: param("q"),
    sort: param("sort"),
    status: param("status"),
  })
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="Item catalog"
        description={`Services and non-stock goods priced in ${currency}. Archived items stay on past receipts.`}
        actions={
          <Link
            href="/pos/setup#add-item"
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Plus className="size-4" />
            Add item
          </Link>
        }
      />
      <RecordTable
        scanProducts
        label="POS items"
        scope={ctx.orgId}
        total={total}
        page={page}
        pageSize={pageSize}
        search="Name, SKU, barcode or category…"
        filters={[
          {
            key: "status",
            label: "All statuses",
            options: [
              { value: "active", label: "Active" },
              { value: "archived", label: "Archived" },
            ],
          },
        ]}
        empty="No items in this view."
        columns={[
          { key: "name", label: "Item", sortable: true },
          { key: "category", label: "Category", sortable: true, secondary: true },
          { key: "barcode", label: "Barcode", secondary: true },
          { key: "price", label: "Price", numeric: true, sortable: true },
          { key: "actions", label: "Actions", numeric: true },
        ]}
        rows={rows.map((item) => ({
          id: item.id,
          label: item.name,
          cells: {
            name: (
              <div className="grid gap-1">
                {item.status === "active" ? (
                  <Link href={"/pos/catalog/" + item.id} className="hover:underline">
                    {item.name}
                  </Link>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {item.name}
                    <BusinessStatus status="archived">Archived</BusinessStatus>
                  </div>
                )}
                <span className="text-xs text-muted-foreground">
                  {item.sku} · {item.kind === "service" ? "Service" : "Good"}
                </span>
              </div>
            ),
            category: item.category ?? "—",
            barcode: item.barcode ?? "—",
            price: (
              <>
                {formatMoney(item.priceCents, item.currency)}
                <span className="block text-xs text-muted-foreground">per {item.unit}</span>
              </>
            ),
            actions: <CatalogControls key={item.id + item.version} item={item} orgId={ctx.orgId} />,
          },
        }))}
      />
    </div>
  )
}
