import { can, requirePermission } from "@templates/auth/guards"
import { listMemberships, listPlans, membershipSummary } from "@templates/memberships"
import { MEMBERSHIP_FILTER_STATES, STATE_LABELS } from "@templates/memberships/definitions"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { Plus, ScanLine } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { StateBadge } from "@/components/memberships"
import { RecordTable } from "@/components/record-table"

export const metadata: Metadata = { title: "Memberships" }

const longDay = (d: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  )
const stamp = new Intl.DateTimeFormat("en", { dateStyle: "medium" })

export default async function MembershipsPage({ searchParams }: PageProps<"/memberships">) {
  const { orgId } = await requirePermission({ membership: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const raw = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v || undefined,
    ]),
  )
  const [{ rows, total, page, pageSize, filter }, summary, plans, canSell, canDesk, canManage] =
    await Promise.all([
      listMemberships({ orgId }, raw),
      membershipSummary({ orgId }),
      listPlans({ orgId }),
      can({ membership: ["sell"] }),
      can({ membership: ["checkin"] }),
      can({ membership: ["manage"] }),
    ])
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...filter, ...patch }))
      if (v !== undefined && v !== "" && !(k === "page" && v === 1)) p.set(k, String(v))
    const s = p.toString()
    return `/memberships${s ? `?${s}` : ""}`
  }
  const button =
    "inline-flex h-9 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-accent [&_svg]:size-4"

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Memberships"
        description="Plans, renewals and who's coming in."
        actions={
          <div className="flex flex-wrap gap-2">
            {canDesk && (
              <Link href="/memberships/desk" className={button}>
                <ScanLine /> Check-in desk
              </Link>
            )}
            {canManage && (
              <Link href="/memberships/plans" className={button}>
                Plans
              </Link>
            )}
            {canSell && (
              <Link
                href="/memberships/new"
                className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 [&_svg]:size-4"
              >
                <Plus /> New membership
              </Link>
            )}
          </div>
        }
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "Active",
            value: summary.active,
            href: qs({ state: "active", page: undefined }),
          },
          {
            label: `Ending in ${summary.soonDays} days`,
            value: summary.expiring,
            href: qs({ state: "expiring", page: undefined }),
            warn: summary.expiring > 0,
          },
          {
            label: "Lapsed, last 30 days",
            value: summary.lapsed,
            href: qs({ state: "expired", page: undefined }),
          },
          { label: "Visits today", value: summary.visitsToday, href: "/memberships/desk" },
        ].map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="rounded-xl border px-4 py-3 hover:bg-muted/50"
          >
            <dt className={cn("text-xs text-muted-foreground", s.warn && "text-warning")}>
              {s.label}
            </dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{s.value}</dd>
          </Link>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by state" className="flex flex-wrap gap-1.5 text-sm">
          {[undefined, ...MEMBERSHIP_FILTER_STATES].map((s) => (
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
              {s ? STATE_LABELS[s] : "All current"}
            </Link>
          ))}
        </nav>
      </div>

      <RecordTable
        extraFilters={["state"]}
        scope={orgId}
        label="Memberships"
        page={page}
        pageSize={pageSize}
        total={total}
        search="Member name or email…"
        filters={[
          {
            key: "plan",
            label: "All plans",
            options: plans.map((p) => ({ value: p.id, label: p.name })),
          },
        ]}
        empty="No memberships in this view."
        columns={[
          { key: "member", label: "Member", sortable: true },
          { key: "plan", label: "Plan", sortable: true, secondary: true },
          { key: "until", label: "Until", sortable: true },
          { key: "visit", label: "Last visit", sortable: true, secondary: true },
          { key: "state", label: "Status", secondary: true },
        ]}
        rows={rows.map((m) => {
          return {
            id: m.id,
            label: m.customerName,
            links: [{ label: "Open record", href: `/memberships/${m.id}` }],
            cells: {
              member: (
                <>
                  <Link href={`/memberships/${m.id}`} className="font-medium hover:underline">
                    {m.customerName}
                  </Link>
                  {m.customerEmail && (
                    <span className="block text-xs text-muted-foreground">{m.customerEmail}</span>
                  )}
                </>
              ),
              plan: m.planName,
              until: (
                <div className="whitespace-nowrap tabular-nums">
                  {longDay(m.periodEnd)}
                  {m.autoRenew && m.status === "active" && (
                    <span className="block text-xs text-muted-foreground">
                      renews automatically
                    </span>
                  )}
                </div>
              ),
              visit: (
                <div className="whitespace-nowrap text-muted-foreground">
                  {m.lastVisit ? stamp.format(m.lastVisit) : "—"}
                </div>
              ),
              state: <StateBadge state={m.state} />,
            },
          }
        })}
      />
    </div>
  )
}
