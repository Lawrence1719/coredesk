import "server-only"

import { db, type TableParams, tableWindow } from "@templates/db"
import { type BusinessEvent, businessEvent, businessEventDelivery } from "@templates/db/schema"
import { and, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm"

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
type Subscriber = {
  name: string
  types: EventType[]
  handle: (event: Event) => Promise<void>
  canRetry?: (event: Event) => Promise<boolean>
}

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
export function subscribe<T extends EventType>(
  name: string,
  type: T,
  handle: Handler<T>,
  canRetry?: (event: Event<T>) => Promise<boolean>,
) {
  if (!/^[a-z0-9_.:-]{1,80}$/.test(name)) throw new Error(`bad subscriber name: ${name}`)
  const existing = registry.get(name)
  if (existing && !existing.types.includes(type))
    throw new Error(`subscriber "${name}" is already registered for another event`)
  registry.set(name, {
    name,
    types: [type],
    handle: handle as Subscriber["handle"],
    canRetry: canRetry as Subscriber["canRetry"],
  })
}

/** Removes every subscriber. For tests. */
export function clearSubscribers() {
  registry.clear()
}

export function subscribers() {
  return [...registry.values()].map((s) => ({ name: s.name, types: s.types }))
}

/** Bound automatic discovery; explicit recovery targets a recorded delivery only. */
const WINDOW_DAYS = 14
/** How long a claimed delivery is held before another dispatcher may retry it. */
const LEASE_MS = 5 * 60_000

/**
 * A time from the database's clock. Due times are compared with the
 * database's now(), so they must be set from the same clock (the app
 * server's clock can drift from it).
 */
const dbNowPlus = (ms: number) => sql`now() + make_interval(secs => ${ms / 1000})`

const inWindow = sql<boolean>`${businessEvent.occurredAt} > now() - make_interval(days => ${WINDOW_DAYS})`
const recoverable = sql<boolean>`(
  (${businessEventDelivery.status} = 'failed' and ${businessEventDelivery.nextAttemptAt} is null)
  or (${businessEventDelivery.status} in ('failed','running') and ${businessEventDelivery.nextAttemptAt} <= now())
)`

/**
 * Runs subscribers for events they haven't handled yet, oldest first.
 * Safe to call from several places at once (after each action, from the
 * cron): each (event, subscriber) is claimed before it runs.
 * Returns how many deliveries succeeded and failed.
 */
export async function dispatchPending(
  opts: {
    orgId?: string
    limit?: number
    /** After commit, deliver just this action's effects using the same leases as cron. */
    eventIds?: string[]
    subscriberNames?: string[]
  } = {},
) {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 1000)
  const result = { done: 0, failed: 0 }
  for (const sub of registry.values()) {
    if (opts.subscriberNames && !opts.subscriberNames.includes(sub.name)) continue
    const due = await db
      .select()
      .from(businessEvent)
      .where(
        and(
          inArray(businessEvent.type, sub.types),
          opts.eventIds ? inArray(businessEvent.id, opts.eventIds) : undefined,
          opts.orgId ? eq(businessEvent.orgId, opts.orgId) : undefined,
          inWindow,
          sql`not business_paused(${businessEvent.orgId})`,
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
      const outcome = await deliver(row as Event, sub, attempt, false)
      if (outcome !== "stale") result[outcome]++
    }
  }
  return result
}

/** A late handler must not overwrite the outcome of a newer lease holder. */
async function deliver(event: Event, sub: Subscriber, attempt: number, manual: boolean) {
  let error: string | null = null
  try {
    await sub.handle(event)
  } catch (e) {
    error = (e instanceof Error ? e.message : String(e)).slice(0, 1000)
  }
  const status = error === null ? "done" : "failed"
  const [saved] = await db
    .update(businessEventDelivery)
    .set({
      status,
      lastError: error,
      handledAt: sql`now()`,
      nextAttemptAt:
        status === "failed" && !manual && attempt < MAX_ATTEMPTS
          ? dbNowPlus(retryDelayMs(attempt))
          : null,
    })
    .where(
      and(
        eq(businessEventDelivery.eventId, event.id),
        eq(businessEventDelivery.subscriber, sub.name),
        eq(businessEventDelivery.status, "running"),
        eq(businessEventDelivery.attempts, attempt),
      ),
    )
    .returning({ id: businessEventDelivery.eventId })
  return saved ? status : "stale"
}

// Both paths acquire the same lease atomically. Manual recovery can only update
// an existing eligible row at the attempt the operator actually reviewed.
async function claim(eventId: string, subscriber: string, expectedAttempts?: number) {
  const lease = dbNowPlus(LEASE_MS)
  const next = {
    status: "running" as const,
    attempts: sql`${businessEventDelivery.attempts} + 1`,
    nextAttemptAt: lease,
  }
  const returning = { attempts: businessEventDelivery.attempts }
  const [row] =
    expectedAttempts !== undefined
      ? await db
          .update(businessEventDelivery)
          .set(next)
          .where(
            and(
              eq(businessEventDelivery.eventId, eventId),
              eq(businessEventDelivery.subscriber, subscriber),
              eq(businessEventDelivery.attempts, expectedAttempts),
              recoverable,
            ),
          )
          .returning(returning)
      : await db
          .insert(businessEventDelivery)
          .values({ eventId, subscriber, status: "running", attempts: 1, nextAttemptAt: lease })
          .onConflictDoUpdate({
            target: [businessEventDelivery.eventId, businessEventDelivery.subscriber],
            set: next,
            setWhere: sql`${businessEventDelivery.status} <> 'done'
          and ${businessEventDelivery.nextAttemptAt} is not null
          and ${businessEventDelivery.nextAttemptAt} <= now()`,
          })
          .returning(returning)
  return row?.attempts ?? null
}

/** Run only this subscriber. Do not drain other pending work or discover historical events. */
export async function retryDeliveryNow(
  orgId: string,
  eventId: string,
  subscriber: string,
  expectedAttempts?: number,
) {
  const [row] = await db
    .select({ event: businessEvent, attempts: businessEventDelivery.attempts })
    .from(businessEvent)
    .innerJoin(businessEventDelivery, eq(businessEventDelivery.eventId, businessEvent.id))
    .where(
      and(
        eq(businessEvent.orgId, orgId),
        eq(businessEvent.id, eventId),
        eq(businessEventDelivery.subscriber, subscriber),
        recoverable,
      ),
    )
  if (!row || (expectedAttempts !== undefined && expectedAttempts !== row.attempts)) return "stale"
  const sub = registry.get(subscriber)
  const event = row.event as Event
  if (!sub || !sub.types.includes(event.type)) return "unavailable"
  if ((await db.execute(sql`select 1 where business_paused(${orgId})`)).length) return "disabled"
  if (sub.canRetry && !(await sub.canRetry(event))) return "disabled"
  const attempt = await claim(eventId, subscriber, row.attempts)
  if (attempt === null) return "stale"
  return deliver(event, sub, attempt, true)
}

/** Boolean compatibility API: true means the retry ran, not that the handler succeeded. */
export async function retryDelivery(orgId: string, eventId: string, subscriber: string) {
  const outcome = await retryDeliveryNow(orgId, eventId, subscriber)
  return outcome === "done" || outcome === "failed"
}

/** The event log: latest events with how each subscriber handled them. */
export async function listEvents(
  orgId: string,
  opts: { table?: TableParams; type?: EventType; limit?: number; attention?: boolean } = {},
) {
  const pagination = tableWindow(
    opts.table,
    { when: businessEvent.occurredAt, event: businessEvent.type },
    [businessEvent.type, sql`${businessEvent.payload}::text`],
    Math.min(opts.limit ?? 50, 200),
  )
  const events = await db
    .select({ ...getTableColumns(businessEvent), inWindow, ...pagination.count })
    .from(businessEvent)
    .where(
      and(
        eq(businessEvent.orgId, orgId),
        pagination.search,
        opts.attention
          ? sql`exists (
          select 1 from ${businessEventDelivery}
          where ${businessEventDelivery.eventId} = ${businessEvent.id} and ${recoverable}
        )`
          : undefined,
        opts.type ? eq(businessEvent.type, opts.type) : undefined,
      ),
    )
    .orderBy(...pagination.order(desc(businessEvent.occurredAt), desc(businessEvent.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
  const deliveries = events.length
    ? await db
        .select({ ...getTableColumns(businessEventDelivery), recoverable })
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
    inWindow: e.inWindow,
    ...(opts.table ? { matching: e.matching } : {}),
    deliveries: deliveries.filter((d) => d.eventId === e.id),
    // Subscribers that should handle it but haven't yet.
    waiting: [...registry.values()]
      .filter((s) => s.types.includes(e.type as EventType))
      .map((s) => s.name)
      .filter((n) => !deliveries.some((d) => d.eventId === e.id && d.subscriber === n)),
  }))
}
