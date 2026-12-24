import { can, requirePermission } from "@templates/auth/guards"
import {
  EVENT_LABELS,
  EVENT_TYPES,
  type EventType,
  listEvents,
  subscribers,
} from "@templates/events"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"

import { redirect } from "next/navigation"
import { RetryDelivery } from "@/components/events"
import { RecordTable } from "@/components/record-table"
import { registerSubscribers } from "@/lib/events"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Event log" }

const time = (d: Date) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(d)

export default async function EventLogPage({ searchParams }: PageProps<"/settings/events">) {
  const { orgId } = await requirePermission({ audit: ["read"] }).catch(() => redirect("/dashboard"))
  registerSubscribers()
  const sp = await searchParams
  const table = tableParams(sp)
  const raw = sp.type
  const type = EVENT_TYPES.includes(raw as EventType) ? (raw as EventType) : undefined
  const canRetry = await can({ audit: ["read", "retry"] })
  const events = await listEvents(orgId, { type, table, attention: sp.delivery === "attention" })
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

      <RecordTable
        filters={[
          {
            key: "delivery",
            label: "All deliveries",
            options: [{ value: "attention", label: "Needs attention" }],
          },
          {
            key: "type",
            label: "All events",
            options: EVENT_TYPES.map((value) => ({ value, label: EVENT_LABELS[value] })),
          },
        ]}
        scope={orgId}
        label="Events"
        {...pageInfo(table, events)}
        search="Event type or payload…"
        empty="No events yet."
        columns={[
          { key: "when", label: "When", sortable: true },
          { key: "event", label: "Event", sortable: true },
          { key: "connections", label: "Connections" },
        ]}
        rows={events.map((e) => {
          return {
            id: e.id,
            label: e.type,
            cells: {
              when: (
                <div className="whitespace-nowrap text-muted-foreground">{time(e.occurredAt)}</div>
              ),
              event: (
                <>
                  <span className="font-medium">{EVENT_LABELS[e.type] ?? e.type}</span>
                  <code className="block max-w-72 truncate text-xs text-muted-foreground">
                    {JSON.stringify(e.payload)}
                  </code>
                </>
              ),
              connections: (
                <div className="min-w-64">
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
                                ? d.recoverable
                                  ? "Lease expired"
                                  : "Running"
                                : d.recoverable
                                  ? `Failed · ${d.attempts} attempts`
                                  : `Retry scheduled · ${time(d.nextAttemptAt!)}`}
                          </span>
                          {d.status === "failed" && d.lastError && (
                            <span className="text-xs text-muted-foreground">{d.lastError}</span>
                          )}
                          {d.recoverable &&
                            (!subs.some(
                              (s) => s.name === d.subscriber && s.types.includes(e.type),
                            ) ? (
                              <span className="text-xs text-danger">
                                Connection unavailable. Reconcile the original record.
                              </span>
                            ) : (
                              canRetry && (
                                <RetryDelivery
                                  orgId={orgId}
                                  eventId={e.id}
                                  subscriber={d.subscriber}
                                  attempts={d.attempts}
                                />
                              )
                            ))}
                        </li>
                      ))}
                      {e.waiting.map((n) => (
                        <li key={n} className="flex items-center gap-2">
                          <code className="text-xs">{n}</code>
                          <span className="text-muted-foreground">
                            {e.inWindow ? "Waiting" : "Outside automatic window"}
                          </span>
                        </li>
                      ))}
                    </ul>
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
