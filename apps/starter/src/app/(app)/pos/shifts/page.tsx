import { requirePermission } from "@templates/auth/guards"
import { formatMoney, getPosSettings, listShifts } from "@templates/pos"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { BusinessStatus } from "@/components/business-status"
import { RecordTable } from "@/components/record-table"

export const metadata: Metadata = { title: "Shifts" }

const stamp = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" })

export default async function ShiftsPage({ searchParams }: PageProps<"/pos/shifts">) {
  const { orgId, user } = await requirePermission({ pos: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const filter = Object.fromEntries(
    Object.entries(sp).map(([key, v]) => [key, Array.isArray(v) ? v[0] : v]),
  )
  const [{ rows, total, pageSize, page }, settings] = await Promise.all([
    listShifts(
      { orgId, user },
      { page: Number(filter.page), q: filter.q, status: filter.status, sort: filter.sort },
    ),
    getPosSettings({ orgId, user }),
  ])
  const money = (c: number) => formatMoney(c, settings.currency)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Shifts"
        description="Each till session, from opening float to the cash count."
      />
      <RecordTable
        scope={orgId}
        label="Shifts"
        page={page}
        pageSize={pageSize}
        total={total}
        search="Register or cashier…"
        filters={[
          {
            key: "status",
            label: "All shifts",
            options: [
              { label: "Open", value: "open" },
              { label: "Closed", value: "closed" },
            ],
          },
        ]}
        empty="No shifts yet."
        columns={[
          { key: "opened", label: "Opened", sortable: true },
          { key: "register", label: "Register", sortable: true },
          { key: "cashier", label: "Cashier", sortable: true, secondary: true },
          { key: "sales", label: "Sales", numeric: true, secondary: true },
          { key: "drawer", label: "Drawer", sortable: true, numeric: true, secondary: true },
        ]}
        rows={rows.map((s) => {
          return {
            id: s.id,
            label: s.registerName,
            links: [{ label: "Open record", href: `/pos/shifts/${s.id}` }],
            cells: {
              opened: (
                <div className="whitespace-nowrap">
                  <Link href={`/pos/shifts/${s.id}`} className="font-medium hover:underline">
                    {stamp.format(s.openedAt)}{" "}
                    {s.businessRef && (
                      <span className="block font-mono text-xs font-normal text-muted-foreground">
                        {s.businessRef}
                      </span>
                    )}
                  </Link>
                </div>
              ),
              register: s.registerName,
              cashier: s.openedBy ?? "—",
              sales: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {money(s.salesCents)}
                  <span className="block text-xs text-muted-foreground">{s.sales} sales</span>
                </div>
              ),
              drawer: (
                <div className="whitespace-nowrap text-right tabular-nums">
                  {s.status === "open" ? (
                    <BusinessStatus status="open">Open</BusinessStatus>
                  ) : (
                    <span
                      className={cn(
                        (s.varianceCents ?? 0) < 0 && "text-danger",
                        (s.varianceCents ?? 0) === 0 && "text-muted-foreground",
                      )}
                    >
                      {(s.varianceCents ?? 0) === 0
                        ? "Matched"
                        : `${money(Math.abs(s.varianceCents ?? 0))} ${(s.varianceCents ?? 0) < 0 ? "short" : "over"}`}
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
