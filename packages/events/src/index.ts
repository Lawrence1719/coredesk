import "server-only"

import { db } from "@templates/db"
import { type BusinessEvent, businessEvent, businessEventDelivery } from "@templates/db/schema"
import { and, desc, eq, inArray, sql } from "drizzle-orm"

import { type EventMap, type EventType, MAX_ATTEMPTS, retryDelayMs } from "./definitions"

export * from "./definitions"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type Event<T extends EventType = EventType> = Omit<BusinessEvent, "type" | "payload"> & {
  type: T
  payload: EventMap[T]
}

/**
 * Announces that something happened. Call it inside the transaction that
 * made the change, so the event exists exactly when the change does.
 * Subscribers run afterwards (see `dispatchPending`).
 */
export async function emit<T extends EventType>(
  t: Tx | typeof db,
  input: {
    orgId: string
    type: T
    payload: EventMap[T]
    ref?: { type: string; id: string }
    actorId?: string | null
  },
) {
  const [row] = await t
    .insert(businessEvent)
    .values({
      orgId: input.orgId,
      type: input.type,
      payload: input.payload,
      refType: input.ref?.type ?? null,
      refId: input.ref?.id ?? null,
      actorId: input.actorId ?? null,
    })
    .returning({ id: businessEvent.id })
  return row?.id ?? null
}

// ---------- Subscribers ----------

type Handler<T extends EventType> = (event: Event<T>) => Promise<void>
type Subscriber = { name: string; types: EventType[]; handle: (event: Event) => Promise<void> }

const registry = new Map<string, Subscriber>()

/**
 * Reacts to events of a type. `name` identifies the subscriber in the
 * delivery log and must stay the same across deploys (renaming it reruns it
 * for recent events).
 *
 * Subscribers run at least once per event: after a crash between the work
 * and the "done" mark, it runs again. Make the work idempotent (check before
 * creating, use unique keys).
 */
export function subscribe<T extends EventType>(name: string, type: T, handle: Handler<T>) {
  if (!/^[a-z0-9_.:-]{1,80}$/.test(name)) throw new Error(`bad subscriber name: ${name}`)
  const existing = registry.get(name)
  if (existing && !existing.types.includes(type))
    throw new Error(`subscriber "${name}" is already registered for another event`)
  registry.set(name, { name, types: [type], handle: handle as Subscriber["handle"] })
}

/** Removes every subscriber. For tests. */
export function clearSubscribers() {
  registry.clear()
}

export function subscribers() {
  return [...registry.values()].map((s) => ({ name: s.name, types: s.types }))
}

/** Events older than this are not picked up again. */
const WINDOW_DAYS = 14
/** How long a claimed delivery is held before another dispatcher may retry it. */
const LEASE_MS = 5 * 60_000

/**
 * A time from the database's clock. Due times are compared with the
 * database's now(), so they must be set from the same clock (the app
 * server's clock can drift from it).
 */
const dbNowPlus = (ms: number) => sql`now() + make_interval(secs => ${ms / 1000})`

/**
 * Runs subscribers for events they haven't handled yet, oldest first.
 * Safe to call from several places at once (after each action, from the
 * cron): each (event, subscriber) is claimed before it runs.
 * Returns how many deliveries succeeded and failed.
 */
export async function dispatchPending(opts: { orgId?: string; limit?: number } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 1000)
  const result = { done: 0, failed: 0 }
  for (const sub of registry.values()) {
    const due = await db
      .select()
      .from(businessEvent)
      .where(
        and(
          inArray(businessEvent.type, sub.types),
          opts.orgId ? eq(businessEvent.orgId, opts.orgId) : undefined,
          sql`${businessEvent.occurredAt} > now() - make_interval(days => ${WINDOW_DAYS})`,
          sql`not exists (
            select 1 from ${businessEventDelivery} d
            where d.event_id = ${businessEvent.id} and d.subscriber = ${sub.name}
              and (d.status = 'done' or d.next_attempt_at is null or d.next_attempt_at > now())
          )`,
        ),
      )
      .orderBy(businessEvent.occurredAt)
      .limit(limit)

    for (const row of due) {
      const attempt = await claim(row.id, sub.name)
      if (attempt === null) continue // someone else has it
      try {
        await sub.handle(row as Event)
        await db
          .update(businessEventDelivery)
          .set({ status: "done", lastError: null, nextAttemptAt: null, handledAt: new Date() })
          .where(
            and(
              eq(businessEventDelivery.eventId, row.id),
              eq(businessEventDelivery.subscriber, sub.name),
            ),
          )
        result.done++
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        await db
          .update(businessEventDelivery)
          .set({
            status: "failed",
            lastError: message.slice(0, 1000),
            nextAttemptAt: attempt >= MAX_ATTEMPTS ? null : dbNowPlus(retryDelayMs(attempt)),
            handledAt: new Date(),
          })
          .where(
            and(
              eq(businessEventDelivery.eventId, row.id),
              eq(businessEventDelivery.subscriber, sub.name),
            ),
          )
        result.failed++
      }
    }
  }
  return result
}

/**
 * Takes a delivery for this dispatcher: a new one, a failure whose retry is
 * due, or a "running" one whose lease ran out (its dispatcher died).
 * Returns the attempt number, or null if it's not ours to run.
 */
async function claim(eventId: string, subscriber: string): Promise<number | null> {
  const lease = dbNowPlus(LEASE_MS)
  const [row] = await db
    .insert(businessEventDelivery)
    .values({ eventId, subscriber, status: "running", attempts: 1, nextAttemptAt: lease })
    .onConflictDoUpdate({
      target: [businessEventDelivery.eventId, businessEventDelivery.subscriber],
      set: {
        status: "running",
        attempts: sql`${businessEventDelivery.attempts} + 1`,
        nextAttemptAt: lease,
      },
      setWhere: sql`${businessEventDelivery.status} <> 'done'
        and ${businessEventDelivery.nextAttemptAt} is not null
        and ${businessEventDelivery.nextAttemptAt} <= now()`,
    })
    .returning({ attempts: businessEventDelivery.attempts })
  return row?.attempts ?? null
}

/** Retries a delivery that gave up, on the next dispatch. */
export async function retryDelivery(orgId: string, eventId: string, subscriber: string) {
  const [ev] = await db
    .select({ id: businessEvent.id })
    .from(businessEvent)
    .where(and(eq(businessEvent.id, eventId), eq(businessEvent.orgId, orgId)))
  if (!ev) return false
  const rows = await db
    .update(businessEventDelivery)
    .set({ nextAttemptAt: sql`now()` })
    .where(
      and(
        eq(businessEventDelivery.eventId, eventId),
        eq(businessEventDelivery.subscriber, subscriber),
        eq(businessEventDelivery.status, "failed"),
      ),
    )
    .returning({ id: businessEventDelivery.eventId })
  return rows.length > 0
}

/** The event log: latest events with how each subscriber handled them. */
export async function listEvents(orgId: string, opts: { type?: EventType; limit?: number } = {}) {
  const events = await db
    .select()
    .from(businessEvent)
    .where(
      and(
        eq(businessEvent.orgId, orgId),
        opts.type ? eq(businessEvent.type, opts.type) : undefined,
      ),
    )
    .orderBy(desc(businessEvent.occurredAt))
    .limit(Math.min(Math.max(opts.limit ?? 50, 1), 200))
  const deliveries = events.length
    ? await db
        .select()
        .from(businessEventDelivery)
        .where(
          inArray(
            businessEventDelivery.eventId,
            events.map((e) => e.id),
          ),
        )
    : []
  return events.map((e) => ({
    ...(e as Event),
    deliveries: deliveries.filter((d) => d.eventId === e.id),
    // Subscribers that should handle it but haven't yet.
    waiting: [...registry.values()]
      .filter((s) => s.types.includes(e.type as EventType))
      .map((s) => s.name)
      .filter((n) => !deliveries.some((d) => d.eventId === e.id && d.subscriber === n)),
  }))
}
