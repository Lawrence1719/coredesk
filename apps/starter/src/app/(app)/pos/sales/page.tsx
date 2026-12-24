import { requirePermission } from "@templates/auth/guards"
import {
  formatMoney,
  formatQuantity,
  listSales,
  registerOptions,
  SALE_STATE_LABELS,
  saleState,
  TENDER_LABELS,
  type Tender,
} from "@templates/pos"
import { PageHeader } from "@templates/ui/card"
import { DatePicker } from "@templates/ui/date-picker"
import { Select } from "@templates/ui/form"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { BusinessStatus } from "@/components/business-status"
import { RecordTable } from "@/components/record-table"

export const metadata: Metadata = { title: "Sales" }

const stamp = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })

export default async function PosSalesPage({ searchParams }: PageProps<"/pos/sales">) {
  const { orgId, user } = await requirePermission({ pos: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const [{ rows, total, page, pageSize, filter, customersEnabled }, registers] = await Promise.all([
    listSales({ orgId, user }, raw),
    registerOptions({ orgId, user }),
  ])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Sales" description="Every sale rung up at the till, newest first." />
      <form action="/pos/sales" className="flex flex-wrap items-end gap-2 text-sm">
        {filter.sort && <input type="hidden" name="sort" value={filter.sort} />}
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Day</span>
          <DatePicker
            name="day"
            placeholder="Any day"
            defaultValue={filter.day ?? ""}
            className="w-44"
          />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">Register</span>
          <Select name="register" defaultValue={filter.register ?? ""}>
            <option value="">All registers</option>
            {registers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1 sm:flex-none">
          <span className="text-xs text-muted-foreground">Search</span>
          <input
            type="search"
            name="q"
            defaultValue={filter.q ?? ""}
            placeholder={customersEnabled ? "Receipt or customer…" : "Receipt number…"}
            className="h-9 w-full rounded-md border bg-transparent px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56"
          />
        </label>
        <button type="submit" className="h-9 rounded-md border px-4 font-medium hover:bg-accent">
          Filter
        </button>
        {(filter.day || filter.register || filter.q) && (
          <Link
            href="/pos/sales"
            className="h-9 px-2 leading-9 text-muted-foreground hover:underline"
          >
            Clear
          </Link>
        )}
      </form>

      <RecordTable
        extraFilters={["day", "register", "q"]}
        scope={orgId}
        label="Sales"
        page={page}
        pageSize={pageSize}
        total={total}
        empty="No sales in this view."
        columns={[
          { key: "number", label: "Receipt", sortable: true },
          { key: "when", label: "When", sortable: true, secondary: true },
          { key: "register", label: "Register", sortable: true, secondary: true },
          ...(customersEnabled ? [{ key: "customer", label: "Customer", secondary: true }] : []),
          { key: "tenders", label: "Paid by", secondary: true },
          { key: "total", label: "Total", sortable: true, numeric: true },
        ]}
        rows={rows.map((s) => {
          const state = saleState(s)
          return {
            id: s.id,
            label: s.number,
            links: [{ label: "Open record", href: `/pos/sales/${s.id}` }],
            cells: {
              number: (
                <>
                  <Link
                    href={`/pos/sales/${s.id}`}
                    className="font-mono font-medium hover:underline"
                  >
                    {s.number}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {formatQuantity(s.items)} items
                  </span>
                </>
              ),
              when: (
                <div className="whitespace-nowrap text-muted-foreground">
                  {stamp.format(s.createdAt)}
                </div>
              ),
              register: s.registerName,
              customer: customersEnabled
                ? (s.customerName ?? <span className="text-muted-foreground">Walk-in</span>)
                : null,
              tenders:
                (s.tenders ?? "")
                  .split(",")
                  .filter(Boolean)
                  .map((t) => TENDER_LABELS[t as Tender] ?? t)
                  .join(" + ") || "—",
              total: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {formatMoney(s.totalCents, s.currency)}
                  {state !== "paid" && (
                    <span className="mt-1 block">
                      <BusinessStatus status={state}>{SALE_STATE_LABELS[state]}</BusinessStatus>
                    </span>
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
