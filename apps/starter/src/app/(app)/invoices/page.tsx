import { can, requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  INVOICE_FILTER_STATES,
  invoiceCustomers,
  invoiceFilterSchema,
  invoiceState,
  invoiceSummary,
  listInvoices,
  QUOTE_FILTER_STATES,
  STATE_LABELS,
  today,
} from "@templates/invoicing"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { Plus, Settings } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { formatDay, StateBadge } from "@/components/invoice-document"
import { RecordTable } from "@/components/record-table"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Invoices" }

const sum = (rows: { currency: string; cents: number }[]) =>
  rows.length ? rows.map((r) => formatMoney(r.cents, r.currency)).join(" · ") : "—"

export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const { orgId } = await requirePermission({ invoice: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const t = today((await currentFeatures()).business.timeZone)
  const [{ rows, total, page, pageSize, filter }, summary, customers, canWrite, canSettings] =
    await Promise.all([
      listInvoices({ orgId }, raw, t),
      invoiceSummary({ orgId }, t),
      invoiceCustomers({ orgId }),
      can({ invoice: ["write"] }),
      can({ invoice: ["settings"] }),
    ])
  const kind = invoiceFilterSchema.parse(raw).kind
  const states = kind === "quote" ? QUOTE_FILTER_STATES : INVOICE_FILTER_STATES
  const customerName = filter.customer
    ? customers.find((c) => c.id === filter.customer)?.name
    : undefined

  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (
        v !== undefined &&
        v !== "" &&
        !(k === "page" && v === 1) &&
        !(k === "kind" && v === "invoice")
      )
        p.set(k, String(v))
    const s = p.toString()
    return `/invoices${s ? `?${s}` : ""}`
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title={kind === "quote" ? "Quotes" : "Invoices"}
        description="Quote, bill and get paid. Sent documents are locked; void and copy to make changes."
        actions={
          <div className="flex gap-2">
            {canSettings && (
              <Link
                href="/invoices/settings"
                aria-label="Invoice settings"
                className="inline-flex size-9 items-center justify-center rounded-md border hover:bg-accent [&_svg]:size-4"
              >
                <Settings />
              </Link>
            )}
            {canWrite && (
              <Link
                href={`/invoices/new?kind=${kind}${filter.customer ? `&customer=${filter.customer}` : ""}`}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 [&_svg]:size-4"
              >
                <Plus /> New {kind}
              </Link>
            )}
          </div>
        }
      />

      {kind === "invoice" && (
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            {
              label: "Outstanding",
              value: sum(summary.outstanding),
              href: qs({ state: "unpaid", page: undefined }),
            },
            {
              label: `Overdue${summary.overdue.length ? ` · ${summary.overdue.reduce((n, r) => n + r.n, 0)}` : ""}`,
              value: sum(summary.overdue),
              href: qs({ state: "overdue", page: undefined }),
              danger: summary.overdue.length > 0,
            },
            {
              label: "Collected, last 30 days",
              value: sum(summary.collected),
              href: qs({ state: "paid", page: undefined }),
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
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex rounded-md border p-0.5 text-sm"
          role="group"
          aria-label="Document type"
        >
          {(["invoice", "quote"] as const).map((k) => (
            <Link
              key={k}
              href={k === "invoice" ? "/invoices" : "/invoices?kind=quote"}
              aria-current={kind === k ? "page" : undefined}
              className={cn(
                "rounded px-3 py-1.5",
                kind === k
                  ? "bg-accent font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {k === "invoice" ? "Invoices" : "Quotes"}
            </Link>
          ))}
        </div>
      </div>

      <nav aria-label="Filter by status" className="-mt-2 flex flex-wrap gap-1.5 text-sm">
        {[undefined, ...states].map((s) => (
          <Link
            key={s ?? "all"}
            href={qs({ state: s, page: undefined })}
            aria-current={filter.state === s ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1",
              filter.state === s
                ? "border-foreground bg-accent font-medium"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {s === "unpaid" ? "Unpaid" : s ? STATE_LABELS[s as keyof typeof STATE_LABELS] : "All"}
          </Link>
        ))}
        {customerName && (
          <Link
            href={qs({ customer: undefined, page: undefined })}
            className="rounded-full border px-3 py-1"
          >
            {customerName} ✕
          </Link>
        )}
      </nav>

      <RecordTable
        extraFilters={["customer", "state"]}
        scope={orgId}
        label={kind === "invoice" ? "Invoices" : "Quotes"}
        page={page}
        pageSize={pageSize}
        total={total}
        search="Number or customer…"
        empty="No documents in this view."
        columns={[
          { key: "number", label: "Number", sortable: true },
          { key: "customer", label: "Customer", sortable: true },
          { key: "issued", label: "Issued", sortable: true, secondary: true },
          {
            key: "due",
            label: kind === "quote" ? "Valid until" : "Due",
            sortable: true,
            secondary: true,
          },
          {
            key: "amount",
            label: kind === "quote" ? "Total" : "Balance",
            sortable: true,
            numeric: true,
          },
          { key: "state", label: "Status", secondary: true },
        ]}
        rows={rows.map((r) => {
          const state = invoiceState(r, t)
          const shown =
            kind === "invoice" && r.status !== "draft"
              ? r.totalCents - r.amountPaidCents
              : r.totalCents
          return {
            id: r.id,
            label: r.number ?? "Draft",
            links: [{ label: "Open record", href: `/invoices/${r.id}` }],
            cells: {
              number: (
                <>
                  <Link
                    href={`/invoices/${r.id}`}
                    className="font-mono font-medium hover:underline"
                  >
                    {r.number ?? "Draft"}
                  </Link>
                </>
              ),
              customer: r.customerName,
              issued: (
                <div className="whitespace-nowrap text-muted-foreground">
                  {formatDay(r.issueDate)}
                </div>
              ),
              due: (
                <div
                  className={cn(
                    "whitespace-nowrap text-muted-foreground",
                    state === "overdue" && "text-danger",
                  )}
                >
                  {r.dueOn ? formatDay(r.dueOn) : "—"}
                </div>
              ),
              amount: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {formatMoney(shown, r.currency)}
                </div>
              ),
              state: <StateBadge state={state} />,
            },
          }
        })}
      />
    </div>
  )
}
