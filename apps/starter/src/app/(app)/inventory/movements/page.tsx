import { requirePermission } from "@templates/auth/guards"
import {
  formatQuantity,
  KIND_LABELS,
  listLocations,
  listMovements,
  MOVEMENT_KINDS,
  REASON_LABELS,
} from "@templates/inventory"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { DatePicker } from "@templates/ui/date-picker"
import { ExportMenu } from "@templates/ui/export-menu"
import { Select } from "@templates/ui/form"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { InventoryTabs } from "@/components/inventory-shared"
import { RecordTable } from "@/components/record-table"

export const metadata: Metadata = { title: "Stock movements" }

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })
const field = "h-9 rounded-md border bg-transparent px-2 text-sm"

export default async function MovementsPage({ searchParams }: PageProps<"/inventory/movements">) {
  const { orgId, user } = await requirePermission({ inventory: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const [{ rows, total, page, pageSize, filter }, locations] = await Promise.all([
    listMovements({ orgId, user }, raw),
    listLocations({ orgId, user }, { includeArchived: true }),
  ])
  const qs = (
    patch: Record<string, string | number | undefined>,
    base = "/inventory/movements",
  ) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (v !== undefined && v !== "" && !(k === "page" && v === 1)) p.set(k, String(v))
    const s = p.toString()
    return `${base}${s ? `?${s}` : ""}`
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Inventory"
        description="Every change to stock, in order. Entries can't be edited; corrections are new entries."
        actions={<ExportMenu href={qs({ page: undefined }, "/inventory/movements/export")} />}
      />
      <InventoryTabs current="/inventory/movements" />

      <form action="/inventory/movements" className="flex flex-wrap gap-2 [&>*]:min-w-0">
        {filter.sort && <input type="hidden" name="sort" value={filter.sort} />}
        <input
          type="search"
          name="q"
          aria-label="Search stock movements"
          maxLength={100}
          placeholder="Product, SKU or reference…"
          className={field}
          defaultValue={filter.q ?? ""}
        />
        {filter.product && <input type="hidden" name="product" value={filter.product} />}
        <Select
          name="location"
          aria-label="Location"
          defaultValue={filter.location ?? ""}
          className={field}
        >
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
        <Select name="kind" aria-label="Type" defaultValue={filter.kind ?? ""} className={field}>
          <option value="">All types</option>
          {MOVEMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </Select>
        <DatePicker
          name="from"
          aria-label="From"
          placeholder="From"
          defaultValue={filter.from ?? ""}
          className="w-40"
        />
        <DatePicker
          name="to"
          aria-label="To"
          placeholder="To"
          defaultValue={filter.to ?? ""}
          className="w-40"
        />
        <button type="submit" className="h-9 rounded-md border px-4 text-sm hover:bg-accent">
          Filter
        </button>
        {(filter.q ||
          filter.product ||
          filter.location ||
          filter.kind ||
          filter.from ||
          filter.to) && (
          <Link
            href="/inventory/movements"
            className="inline-flex h-9 items-center px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Clear
          </Link>
        )}
      </form>

      <RecordTable
        extraFilters={["product", "location", "kind", "from", "to", "q"]}
        scope={orgId}
        label="Stock movements"
        page={page}
        pageSize={pageSize}
        total={total}
        empty="No stock movements in this view."
        columns={[
          { key: "when", label: "When", sortable: true },
          { key: "product", label: "Product", sortable: true },
          { key: "location", label: "Location", sortable: true, secondary: true },
          { key: "kind", label: "Type", sortable: true, secondary: true },
          { key: "change", label: "Change", sortable: true, numeric: true },
          { key: "after", label: "After", sortable: true, numeric: true, secondary: true },
        ]}
        rows={rows.map((m) => {
          return {
            id: m.id,
            label: m.productName,
            links: [{ label: "Open product", href: `/inventory/${m.productId}` }],
            cells: {
              when: (
                <div className="whitespace-nowrap text-muted-foreground">
                  <time dateTime={m.createdAt.toISOString()}>{when.format(m.createdAt)}</time>
                  {m.byName && <span className="block text-xs">{m.byName}</span>}
                </div>
              ),
              product: (
                <>
                  <Link href={`/inventory/${m.productId}`} className="font-medium hover:underline">
                    {m.productName}
                  </Link>
                  <span className="block font-mono text-xs text-muted-foreground">{m.sku}</span>
                </>
              ),
              location: m.locationName,
              kind: (
                <>
                  {KIND_LABELS[m.kind]}
                  {m.reason && (
                    <span className="block text-xs text-muted-foreground">
                      {REASON_LABELS[m.reason as keyof typeof REASON_LABELS] ?? m.reason}
                    </span>
                  )}
                  {m.reference && (
                    <span className="block font-mono text-xs text-muted-foreground">
                      {m.reference}
                    </span>
                  )}
                </>
              ),
              change: (
                <div
                  className={cn(
                    "whitespace-nowrap text-right font-medium tabular-nums",
                    m.quantityMilli > 0 && "text-success",
                    m.quantityMilli < 0 && "text-danger",
                  )}
                >
                  {m.quantityMilli > 0 ? "+" : m.quantityMilli < 0 ? "−" : "±"}
                  {formatQuantity(Math.abs(m.quantityMilli), m.unit)}
                </div>
              ),
              after: (
                <div className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                  {formatQuantity(m.balanceAfterMilli, m.unit)}
                </div>
              ),
            },
          }
        })}
      />
    </div>
  )
}
