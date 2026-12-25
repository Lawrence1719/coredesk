import { can, requirePermission } from "@templates/auth/guards"
import {
  addDays,
  bookingSummary,
  formatDayLabel,
  formatTime,
  isDay,
  listBookings,
  listResources,
  localParts,
  STATUS_LABELS,
} from "@templates/bookings"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { EmptyState } from "@templates/ui/states"
import { Plus } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { BusinessStatus } from "@/components/business-status"
import { Collections } from "@/components/service-collections"

export const metadata: Metadata = { title: "Bookings" }

const DAYS = 7

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  const { orgId } = await requirePermission({ booking: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const sp = await searchParams
  const summary = await bookingSummary({ orgId })
  const from = typeof sp.from === "string" && isDay(sp.from) ? sp.from : summary.day
  const resource = typeof sp.resource === "string" ? sp.resource : undefined
  const [{ rows, timeZone }, resources, canWrite, canManage] = await Promise.all([
    listBookings({ orgId }, { from, days: DAYS, resourceId: resource }),
    listResources({ orgId }),
    can({ booking: ["write"] }),
    can({ booking: ["manage"] }),
  ])
  const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i))
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ from, resource, ...patch })) if (v) p.set(k, v)
    return `/bookings?${p}`
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Bookings"
        description={`Appointments and reservations. Times in ${timeZone}.`}
        actions={
          canWrite && (
            <Link
              href="/bookings/new"
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 [&_svg]:size-4"
            >
              <Plus /> New booking
            </Link>
          )
        }
      />
      <Collections orgId={orgId} source="booking" expanded={sp.payments === "open"} />

      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          ["Today", summary.today],
          ["Next 7 days", summary.week],
          ["Waiting for approval", summary.pending],
        ].map(([label, n]) => (
          <div key={label} className="rounded-xl border px-4 py-3">
            <dt
              className={cn(
                "text-xs text-muted-foreground",
                label === "Waiting for approval" && Number(n) > 0 && "text-danger",
              )}
            >
              {label}
            </dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>

      {resources.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="Bookings haven’t been set up yet."
          description={canManage ? "Add your services and choose who can be booked." : undefined}
          actions={
            canManage && (
              <Link href="/bookings/setup" className="underline underline-offset-4">
                Set up bookings
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm">
              <Link
                href={qs({ from: addDays(from, -DAYS) })}
                className="rounded-md border px-3 py-1.5 hover:bg-accent"
                aria-label="Previous week"
              >
                ←
              </Link>
              <Link
                href={qs({ from: summary.day })}
                className="rounded-md border px-3 py-1.5 hover:bg-accent"
              >
                Today
              </Link>
              <Link
                href={qs({ from: addDays(from, DAYS) })}
                className="rounded-md border px-3 py-1.5 hover:bg-accent"
                aria-label="Next week"
              >
                →
              </Link>
            </div>
            <nav aria-label="Filter by person" className="flex flex-wrap gap-1.5 text-sm">
              {[{ id: undefined, name: "Everyone" }, ...resources].map((r) => (
                <Link
                  key={r.id ?? "all"}
                  href={qs({ resource: r.id })}
                  aria-current={resource === r.id ? "page" : undefined}
                  className={cn(
                    "rounded-full border px-3 py-1",
                    resource === r.id
                      ? "border-foreground bg-accent font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {r.name}
                </Link>
              ))}
            </nav>
          </div>

          <div className="grid gap-4">
            {days.map((d) => {
              const items = rows.filter((r) => localParts(r.startsAt, timeZone).day === d)
              return (
                <section key={d} aria-label={formatDayLabel(d)} className="grid gap-2">
                  <h2
                    className={cn("text-sm font-semibold", d === summary.day && "text-foreground")}
                  >
                    {formatDayLabel(d)}
                    {d === summary.day && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">today</span>
                    )}
                  </h2>
                  {items.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No bookings.</p>
                  ) : (
                    <ul className="divide-y rounded-xl border">
                      {items.map((b) => (
                        <li key={b.id}>
                          <Link
                            href={`/bookings/${b.id}`}
                            className={cn(
                              "flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-3 text-sm hover:bg-muted/50",
                              (b.status === "cancelled" || b.status === "no_show") &&
                                "text-muted-foreground",
                            )}
                          >
                            <span className="w-28 shrink-0 font-medium tabular-nums">
                              {formatTime(b.startsAt, timeZone)}–{formatTime(b.endsAt, timeZone)}
                            </span>
                            <span
                              className={cn(
                                "min-w-0 flex-1",
                                b.status === "cancelled" && "line-through",
                              )}
                            >
                              {b.customerName} · {b.serviceName}{" "}
                              {b.businessRef && (
                                <span className="block font-mono text-xs font-normal text-muted-foreground">
                                  {b.businessRef}
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-muted-foreground">{b.resourceName}</span>
                            {b.status !== "confirmed" && (
                              <BusinessStatus status={b.status}>
                                {STATUS_LABELS[b.status]}
                              </BusinessStatus>
                            )}
                            {b.source === "online" && (
                              <span className="text-xs text-muted-foreground">online</span>
                            )}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
