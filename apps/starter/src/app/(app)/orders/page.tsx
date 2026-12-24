import { can, requirePermission } from "@templates/auth/guards"
import { moduleEnabled } from "@templates/features"
import {
  formatMoney,
  listOrders,
  ORDER_STATUSES,
  orderSummary,
  STATUS_LABELS,
  today,
} from "@templates/orders"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { Plus } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { formatDay } from "@/components/invoice-document"
import { OrderBadge } from "@/components/order-badge"
import { RecordTable } from "@/components/record-table"

export const metadata: Metadata = { title: "Orders" }

const sum = (rows: { currency: string; cents: number }[]) =>
  rows.length ? rows.map((r) => formatMoney(r.cents, r.currency)).join(" + ") : "—"

export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  const { orgId } = await requirePermission({ order: ["read"] }).catch(() => redirect("/dashboard"))
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const t = today()
  const canReadInvoice =
    (await moduleEnabled(orgId, "invoicing")) && (await can({ invoice: ["read"] }))
  if (!canReadInvoice && raw.sort?.replace(/^-/, "") === "invoice") delete raw.sort
  const [{ rows, total, page, pageSize, filter }, summary, canWrite] = await Promise.all([
    listOrders({ orgId }, raw, t),
    orderSummary({ orgId }, t),
    can({ order: ["write"] }),
  ])
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (v !== undefined && v !== "" && !(k === "page" && v === 1)) p.set(k, String(v))
    const s = p.toString()
    return `/orders${s ? `?${s}` : ""}`
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Orders"
        description="From request to delivery: confirm, ship from stock, invoice."
        actions={
          canWrite && (
            <Link
              href={`/orders/new${filter.customer ? `?customer=${filter.customer}` : ""}`}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 [&_svg]:size-4"
            >
              <Plus /> New order
            </Link>
          )
        }
      />

      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          {
            label: `Open orders · ${summary.open.reduce((n, r) => n + r.n, 0)}`,
            value: sum(summary.open),
            href: qs({ status: "confirmed", due: undefined, page: undefined }),
          },
          {
            label: "Due to ship",
            value: String(summary.due),
            href: qs({ due: "1", status: undefined, page: undefined }),
            danger: summary.due > 0,
          },
          {
            label: "Fulfilled, last 30 days",
            value: sum(summary.fulfilled),
            href: qs({ status: "fulfilled", due: undefined, page: undefined }),
          },
        ].map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="rounded-xl border px-4 py-3 hover:bg-muted/50"
          >
            <dt className={cn("text-xs text-muted-foreground", s.danger && "text-danger")}>
              {s.label}
            </dt>
            <dd className="mt-1 truncate text-xl font-semibold tabular-nums">{s.value}</dd>
          </Link>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5 text-sm">
          {[undefined, ...ORDER_STATUSES].map((s) => (
            <Link
              key={s ?? "all"}
              href={qs({ status: s, due: undefined, page: undefined })}
              aria-current={filter.status === s && !filter.due ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1",
                filter.status === s && !filter.due
                  ? "border-foreground bg-accent font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {s ? STATUS_LABELS[s] : "All"}
            </Link>
          ))}
        </nav>
      </div>

      <RecordTable
        extraFilters={["customer", "status", "due"]}
        scope={orgId}
        label="Orders"
        page={page}
        pageSize={pageSize}
        total={total}
        search="Number or customer…"
        empty="No orders in this view."
        columns={[
          { key: "number", label: "Order", sortable: true },
          { key: "customer", label: "Customer", sortable: true },
          { key: "ordered", label: "Ordered", sortable: true, secondary: true },
          { key: "wanted", label: "Wanted by", sortable: true, secondary: true },
          { key: "total", label: "Total", sortable: true, numeric: true, secondary: true },
          { key: "status", label: "Status", sortable: true },
          ...(canReadInvoice
            ? [{ key: "invoice", label: "Invoice", sortable: true, secondary: true }]
            : []),
        ]}
        rows={rows.map((o) => {
          const due = o.status === "confirmed" && !!o.requestedOn && o.requestedOn <= t
          return {
            id: o.id,
            label: o.number,
            links: [{ label: "Open record", href: `/orders/${o.id}` }],
            cells: {
              number: (
                <>
                  <Link href={`/orders/${o.id}`} className="font-mono font-medium hover:underline">
                    {o.number}
                  </Link>
                </>
              ),
              customer: o.customerName,
              ordered: (
                <div className="whitespace-nowrap text-muted-foreground">
                  {formatDay(o.orderDate)}
                </div>
              ),
              wanted: (
                <div
                  className={cn("whitespace-nowrap text-muted-foreground", due && "text-danger")}
                >
                  {o.requestedOn ? formatDay(o.requestedOn) : "—"}
                </div>
              ),
              total: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {formatMoney(o.totalCents, o.currency)}
                </div>
              ),
              status: <OrderBadge status={o.status} due={due} />,
              invoice: canReadInvoice ? (
                <>
                  {o.invoiceId ? (
                    <Link href={`/invoices/${o.invoiceId}`} className="text-xs hover:underline">
                      {o.invoiceNumber ?? "Draft"}
                      {o.invoicePaid && <span className="ml-1 text-success">· paid</span>}
                    </Link>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </>
              ) : null,
            },
          }
        })}
      />
    </div>
  )
}
