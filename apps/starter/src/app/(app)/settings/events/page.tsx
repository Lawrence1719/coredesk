import { requirePermission } from "@templates/auth/guards"
import {
  EVENT_LABELS,
  EVENT_TYPES,
  type EventType,
  listEvents,
  subscribers,
} from "@templates/events"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { RetryDelivery } from "@/components/events"
import { registerSubscribers } from "@/lib/events"

export const metadata: Metadata = { title: "Event log" }

const time = (d: Date) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(d)

export default async function EventLogPage({ searchParams }: PageProps<"/settings/events">) {
  const { orgId } = await requirePermission({ audit: ["read"] }).catch(() => redirect("/dashboard"))
  registerSubscribers()
  const raw = (await searchParams).type
  const type = EVENT_TYPES.includes(raw as EventType) ? (raw as EventType) : undefined
  const events = await listEvents(orgId, { type, limit: 100 })
  const subs = subscribers()

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Event log"
        description="What happened across the business, and what each connection did about it."
      />
      <Card className="grid gap-2 p-4 text-sm">
        <h2 className="font-semibold">Connections</h2>
        <ul className="grid gap-1 text-muted-foreground sm:grid-cols-2">
          {subs.map((s) => (
            <li key={s.name}>
              <code className="text-xs text-foreground">{s.name}</code> on{" "}
              {s.types.map((t) => EVENT_LABELS[t]).join(", ")}
            </li>
          ))}
        </ul>
      </Card>
      <nav className="flex flex-wrap gap-1.5 text-xs" aria-label="Filter by event">
        <Link
          href="/settings/events"
          className={`rounded-full border px-2.5 py-1 ${!type ? "bg-accent font-medium" : "hover:bg-accent"}`}
        >
          All
        </Link>
        {EVENT_TYPES.map((t) => (
          <Link
            key={t}
            href={`/settings/events?type=${t}`}
            className={`rounded-full border px-2.5 py-1 ${type === t ? "bg-accent font-medium" : "hover:bg-accent"}`}
          >
            {EVENT_LABELS[t]}
          </Link>
        ))}
      </nav>
      <Card className="overflow-x-auto p-0">
        {events.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No events yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">When</th>
                <th className="px-4 py-2 font-medium">Event</th>
                <th className="px-4 py-2 font-medium">Connections</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {events.map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                    {time(e.occurredAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="font-medium">{EVENT_LABELS[e.type] ?? e.type}</span>
                    <code className="block max-w-72 truncate text-xs text-muted-foreground">
                      {JSON.stringify(e.payload)}
                    </code>
                  </td>
                  <td className="min-w-64 px-4 py-2.5">
                    {e.deliveries.length === 0 && e.waiting.length === 0 ? (
                      <span className="text-muted-foreground">None</span>
                    ) : (
                      <ul className="grid gap-1">
                        {e.deliveries.map((d) => (
                          <li key={d.subscriber} className="flex flex-wrap items-center gap-2">
                            <code className="text-xs">{d.subscriber}</code>
                            <span
                              className={
                                d.status === "done"
                                  ? "text-success"
                                  : d.status === "failed"
                                    ? "text-danger"
                                    : "text-muted-foreground"
                              }
                            >
                              {d.status === "done"
                                ? "Done"
                                : d.status === "running"
                                  ? "Running"
                                  : d.nextAttemptAt
                                    ? `Failed, retrying (${d.attempts})`
                                    : `Gave up after ${d.attempts}`}
                            </span>
                            {d.status === "failed" && d.lastError && (
                              <span className="text-xs text-muted-foreground">{d.lastError}</span>
                            )}
                            {d.status === "failed" && !d.nextAttemptAt && (
                              <RetryDelivery eventId={e.id} subscriber={d.subscriber} />
                            )}
                          </li>
                        ))}
                        {e.waiting.map((n) => (
                          <li key={n} className="flex items-center gap-2">
                            <code className="text-xs">{n}</code>
                            <span className="text-muted-foreground">Waiting</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}
