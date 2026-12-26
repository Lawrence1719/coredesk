import { can, requirePermission } from "@coredesk/auth/guards"
import {
  formatMoney,
  formatQuantity,
  getProduct,
  InventoryError,
  KIND_LABELS,
  REASON_LABELS,
  stockValue,
} from "@coredesk/inventory"
import { Card } from "@coredesk/ui/card"
import { cn } from "@coredesk/ui/cn"
import { EmptyState } from "@coredesk/ui/states"
import { Pencil } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { BusinessStatus } from "@/components/business-status"
import { CustomDetails } from "@/components/custom-fields"
import { ProductStatusActions, StockActions } from "@/components/inventory"
import { StockBadge } from "@/components/inventory-shared"
import { QRLabel } from "@/components/qr-label"
import { RecordDetail } from "@/components/record-detail"
import { RecordReference } from "@/components/record-reference"
import { timeAgo } from "@/components/time-ago"
import { recordFields } from "@/lib/custom-record"

import { productImages } from "@/lib/product-media"

export const metadata: Metadata = { title: "Product" }

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })

export default async function ProductPage({ params }: PageProps<"/inventory/[id]">) {
  const { id } = await params
  const ctx = await requirePermission({ inventory: ["read"] }).catch(() => redirect("/dashboard"))
  const data = await getProduct(ctx, id).catch((e) => {
    if (e instanceof InventoryError) notFound()
    throw e
  })
  const { product: p, levels, movements, onHandMilli } = data
  const [canMove, canCount, canManage, images] = await Promise.all([
    can({ inventory: ["move"] }),
    can({ inventory: ["adjust"] }),
    can({ inventory: ["manage"] }),
    productImages(ctx.orgId, [p.id]),
  ])
  const imageId = images.get(p.id)
  const archived = p.status === "archived"

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          {imageId && (
            <a
              href={`/api/files/${imageId}?inline=1`}
              target="_blank"
              rel="noopener"
              className="shrink-0"
              aria-label="View full product image"
            >
              <img
                className="size-20 rounded-lg border object-contain"
                src={`/api/files/${imageId}?inline=1`}
                alt={p.name}
              />
            </a>
          )}
          <div className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
            <Link href="/inventory" className="text-sm text-muted-foreground hover:text-foreground">
              ← Inventory
            </Link>
            <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
              {p.name}
              <StockBadge onHand={onHandMilli} reorderPoint={p.reorderPointMilli} />
              {archived && <BusinessStatus status="archived">Archived</BusinessStatus>}
            </h1>
            <p className="font-mono text-sm text-muted-foreground">
              <RecordReference code={p.sku} />
              {p.barcode && ` · ${p.barcode}`}
              {p.category && <span className="font-sans"> · {p.category}</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <QRLabel name={p.name} value={p.barcode || p.sku} reference={p.barcode || p.sku} />
          {canManage && (
            <>
              <Link
                href={`/inventory/${p.id}/edit`}
                className="inline-flex h-9 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-accent [&_svg]:size-4"
              >
                <Pencil /> Edit
              </Link>
              <ProductStatusActions
                id={p.id}
                sku={p.sku}
                archived={archived}
                canDelete={movements.length === 0}
              />
            </>
          )}
        </div>
      </div>

      <RecordDetail
        type="product"
        id={id}
        activity={
          <Card className="p-0">
            <div className="flex items-center justify-between border-b px-5 py-3">
              <h2 className="text-sm font-semibold">Stock movements</h2>
              <Link
                href={`/inventory/movements?product=${p.id}`}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Full ledger →
              </Link>
            </div>
            {movements.length === 0 ? (
              <EmptyState title="No stock movements yet." />
            ) : (
              <ol className="divide-y">
                {movements.map((m) => (
                  <li
                    key={m.id}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-3 text-sm"
                  >
                    <span
                      className={cn(
                        "w-20 shrink-0 text-right font-medium tabular-nums",
                        m.quantityMilli > 0 && "text-success",
                        m.quantityMilli < 0 && "text-danger",
                      )}
                    >
                      {m.quantityMilli > 0 ? "+" : m.quantityMilli < 0 ? "−" : "±"}
                      {formatQuantity(Math.abs(m.quantityMilli))}
                    </span>
                    <span className="min-w-0 flex-1">
                      {KIND_LABELS[m.kind]}
                      {m.reason &&
                        ` · ${REASON_LABELS[m.reason as keyof typeof REASON_LABELS] ?? m.reason}`}{" "}
                      · {m.locationName}
                      {m.reference && (
                        <span className="font-mono text-xs text-muted-foreground">
                          {" "}
                          {m.reference}
                        </span>
                      )}
                      {m.note && (
                        <span className="block text-xs text-muted-foreground">{m.note}</span>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatQuantity(m.balanceAfterMilli, p.unit)} after ·{" "}
                      <time dateTime={m.createdAt.toISOString()} title={when.format(m.createdAt)}>
                        {timeAgo(m.createdAt)}
                      </time>
                      {m.byName && ` · ${m.byName}`}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        }
      >
        <dl className="grid gap-3 sm:grid-cols-4">
          {[
            ["On hand", formatQuantity(onHandMilli, p.unit)],
            ["Value at cost", formatMoney(stockValue(onHandMilli, p.costCents), p.currency)],
            [
              "Cost / price",
              `${formatMoney(p.costCents, p.currency)} / ${formatMoney(p.priceCents, p.currency)}`,
            ],
            [
              "Reorder at",
              p.reorderPointMilli ? formatQuantity(p.reorderPointMilli, p.unit) : "No alert",
            ],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border px-4 py-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <CustomDetails data={await recordFields(ctx.orgId, "product", id)} />
        <div
          className={cn(
            "grid items-start gap-6",
            (canMove || canCount) && "lg:grid-cols-[minmax(0,1fr)_22rem]",
          )}
        >
          <div className="grid gap-4 empty:hidden">
            {(canMove || canCount) && (
              <Card className="p-5">
                <StockActions
                  productId={p.id}
                  unit={p.unit}
                  canCount={canCount}
                  archived={archived}
                  locations={levels.map((l) => ({
                    id: l.locationId,
                    name: l.locationName,
                    movable: canMove && l.movable,
                    countable: canCount && l.countable,
                    quantityMilli: l.quantityMilli,
                    movementVersion: l.movementVersion,
                    active: l.locationStatus === "active",
                  }))}
                />
              </Card>
            )}
          </div>

          <Card className="grid gap-3 p-5">
            <h2 className="text-sm font-semibold">By location</h2>
            {levels.length === 0 ? (
              <EmptyState compact className="p-0" title="No locations yet." />
            ) : (
              <ul className="grid gap-2 text-sm">
                {levels.map((l) => (
                  <li key={l.locationId} className="flex justify-between gap-3">
                    <span className={cn(l.locationStatus !== "active" && "text-muted-foreground")}>
                      {l.locationName}
                    </span>
                    <span className="tabular-nums">{formatQuantity(l.quantityMilli, p.unit)}</span>
                  </li>
                ))}
              </ul>
            )}
            {p.description && (
              <p className="border-t pt-3 text-sm whitespace-pre-line text-muted-foreground">
                {p.description}
              </p>
            )}
          </Card>
        </div>
      </RecordDetail>
    </div>
  )
}
