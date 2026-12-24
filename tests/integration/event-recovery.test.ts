import { createRule, decide } from "@templates/approvals"
import { can } from "@templates/auth/guards"
import { db } from "@templates/db"
import { auditLog, businessEvent, businessEventDelivery, moneyEntry } from "@templates/db/schema"
import {
  dispatchPending,
  listEvents,
  retryDelivery,
  retryDeliveryNow,
  subscribe,
} from "@templates/events"
import { getExpense, submitExpense } from "@templates/expenses"
import { setFeatures } from "@templates/features"
import { and, eq, sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { retryDeliveryAction } from "@/app/actions/events"
import { addMember, newOrgOwner } from "../setup/client"

async function failed(orgId: string, days: number, subscriber: string, due = false) {
  const id = crypto.randomUUID()
  await db.insert(businessEvent).values({
    id,
    orgId,
    type: "stock.low",
    occurredAt: sql`now() - make_interval(days => ${days})`,
    payload: { productId: crypto.randomUUID(), onHand: 0, reorderPoint: 1 },
  })
  await db.insert(businessEventDelivery).values({
    eventId: id,
    subscriber,
    attempts: 6,
    status: "failed",
    lastError: "offline",
    nextAttemptAt: due ? sql`now() - interval '1 minute'` : null,
  })
  return id
}

const delivery = async (eventId: string, subscriber: string) =>
  (
    await db
      .select()
      .from(businessEventDelivery)
      .where(
        and(
          eq(businessEventDelivery.eventId, eventId),
          eq(businessEventDelivery.subscriber, subscriber),
        ),
      )
  )[0]!

it("recovers exhausted and previously stranded deliveries without opening historical discovery", async () => {
  const { orgId } = await newOrgOwner("Retry window")
  const name = "recovery.window"
  const seen: string[] = []
  subscribe(name, "stock.low", async (e) => {
    seen.push(e.id)
  })
  const ids = []
  for (const age of [13, 14, 15]) {
    const id = await failed(orgId, age, name, age === 15)
    ids.push(id)
    expect(await retryDelivery(orgId, id, name)).toBe(true)
    await dispatchPending({ orgId })
    expect(await delivery(id, name)).toMatchObject({
      status: "done",
      attempts: 7,
      nextAttemptAt: null,
      lastError: null,
    })
  }
  expect(seen).toEqual(ids)
  await failed(orgId, 30, "retired.handler")
  await dispatchPending({ orgId })
  expect(seen).toEqual(ids)
})

it("claims one subscriber only and respects current ownership, attempt and lease", async () => {
  const { orgId } = await newOrgOwner("Recovery")
  const other = await newOrgOwner("Other")
  const id = await failed(orgId, 18, "recovery.once")
  const otherEvent = await failed(orgId, 17, "recovery.once")
  let calls = 0
  const name = "recovery.once"
  expect(await retryDeliveryNow(orgId, id, name, 6)).toBe("unavailable")
  subscribe(name, "stock.low", async () => {
    calls++
  })
  await db
    .insert(businessEventDelivery)
    .values({ eventId: id, subscriber: "recovery.sibling", status: "done", attempts: 1 })
  expect(await retryDeliveryNow(other.orgId, id, name, 6)).toBe("stale")
  expect(await retryDeliveryNow(orgId, id, name, 5)).toBe("stale")
  const retry = () => retryDeliveryNow(orgId, id, name, 6)
  expect((await Promise.all([retry(), retry()])).sort()).toEqual(["done", "stale"])
  expect(await retry()).toBe("stale")
  expect(calls).toBe(1)
  expect(await delivery(id, "recovery.sibling")).toMatchObject({ status: "done", attempts: 1 })
  expect(await delivery(otherEvent, name)).toMatchObject({ status: "failed", attempts: 6 })
  const where = eq(businessEventDelivery.eventId, otherEvent)
  await db
    .update(businessEventDelivery)
    .set({ status: "running", nextAttemptAt: sql`now() + interval '1 minute'` })
    .where(where)
  expect(await retryDeliveryNow(orgId, otherEvent, name, 6)).toBe("stale")
  await db
    .update(businessEventDelivery)
    .set({ nextAttemptAt: sql`now() - interval '1 minute'` })
    .where(where)
  expect(await retryDeliveryNow(orgId, otherEvent, name, 6)).toBe("done")
  expect(calls).toBe(2)
})

it("does not let an expired runner overwrite a later successful attempt", async () => {
  const { orgId } = await newOrgOwner("Expired runner")
  const name = "recovery.slow"
  const id = await failed(orgId, 18, name)
  let release!: () => void
  let started!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  let calls = 0
  subscribe(name, "stock.low", async () => {
    if (++calls === 1) {
      started()
      await held
      throw new Error("late failure")
    }
  })
  const slow = retryDeliveryNow(orgId, id, name, 6)
  await ready
  try {
    await db
      .update(businessEventDelivery)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(businessEventDelivery.eventId, id))
    expect(await retryDeliveryNow(orgId, id, name, 7)).toBe("done")
  } finally {
    release()
  }
  expect(await slow).toBe("stale")
  expect(await delivery(id, name)).toMatchObject({ status: "done", attempts: 8, lastError: null })
})

it("leaves an unsuccessful manual run actionable and rejects stale duplicate clicks", async () => {
  const { orgId } = await newOrgOwner("Manual failure")
  const name = "recovery.fails"
  subscribe(name, "stock.low", async () => {
    throw new Error("still offline")
  })
  const id = await failed(orgId, 20, name)
  expect(await retryDeliveryNow(orgId, id, name, 6)).toBe("failed")
  expect(await retryDeliveryNow(orgId, id, name, 6)).toBe("stale")
  expect(await delivery(id, name)).toMatchObject({
    status: "failed",
    attempts: 7,
    lastError: "still offline",
    nextAttemptAt: null,
  })
  const log = await listEvents(orgId, { attention: true })
  expect(log.map((e) => e.id)).toEqual([id])
  expect(log[0]?.deliveries[0]?.recoverable).toBe(true)
})

it("recovers a reviewed expense exactly once, under the active business and current policy", async () => {
  const owner = await newOrgOwner("Settlement")
  const orgId = owner.orgId
  const ctx = { orgId, user: owner }
  const staff = await addMember(owner, "member")
  const admin = await addMember(owner, "admin")
  const accountant = await addMember(owner, "accountant")
  const other = await newOrgOwner("Elsewhere")
  await createRule(ctx, {
    docType: "expense",
    name: "Equipment",
    steps: [{ approverType: "role", approverRole: "owner" }],
  })
  const { approval, expense } = await submitExpense(
    { orgId, user: staff },
    {
      spentOn: new Date().toISOString().slice(0, 10),
      currency: "USD",
      paidVia: "card",
      amount: "49.95",
      category: "equipment",
      description: "Replacement scale",
    },
  )
  if (approval.status !== "pending") throw new Error("Expected review")
  await decide(ctx, approval.requestId, { approved: true })
  const [original] = await db
    .select()
    .from(businessEvent)
    .where(and(eq(businessEvent.orgId, orgId), eq(businessEvent.type, "approval.decided")))
  if (!original) throw new Error("Missing approval event")
  // Recreate the saved payload at its historical timestamp; event rows are immutable.
  const id = crypto.randomUUID()
  const name = "expenses.settle"
  await db
    .insert(businessEvent)
    .values({ ...original, id, occurredAt: sql`now() - interval '20 days'` })
  await db
    .insert(businessEventDelivery)
    .values({ eventId: id, subscriber: name, status: "failed", attempts: 6 })
  const retry = () => retryDeliveryAction(orgId, id, name, 6)
  const entries = () => db.select().from(moneyEntry).where(eq(moneyEntry.refId, expense.id))
  admin.client.asCurrentRequest()
  expect(await can({ audit: ["read", "retry"] })).toBe(true)
  accountant.client.asCurrentRequest()
  expect(await can({ audit: ["read"] })).toBe(true)
  expect(await can({ audit: ["read", "retry"] })).toBe(false)
  expect(await retry()).toMatchObject({ ok: false })
  other.client.asCurrentRequest()
  expect(await retry()).toMatchObject({ ok: false })
  expect(await retryDeliveryAction(other.orgId, id, name, 6)).toMatchObject({ ok: false })
  owner.client.asCurrentRequest()
  await setFeatures(ctx, { modules: { expenses: false } })
  expect(await retry()).toMatchObject({ ok: false })
  expect(await entries()).toHaveLength(0)
  expect(await delivery(id, name)).toMatchObject({ attempts: 6, status: "failed" })
  await setFeatures(ctx, { modules: { expenses: true } })
  expect(await retry()).toMatchObject({ ok: true })
  expect(await retry()).toMatchObject({ ok: false })
  expect((await getExpense(orgId, expense.id))?.expense.status).toBe("approved")
  expect(await entries()).toMatchObject([
    { orgId, amountCents: -4995, currency: "USD", source: "expense" },
  ])
  expect(await listEvents(orgId, { attention: true })).toHaveLength(0)
  expect(
    await db
      .select()
      .from(businessEventDelivery)
      .where(eq(businessEventDelivery.eventId, original.id)),
  ).toHaveLength(0)
  expect(
    await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "event.retried"), eq(auditLog.targetId, id))),
  ).toMatchObject([{ orgId, actorId: owner.id, metadata: { subscriber: name, outcome: "done" } }])
})
