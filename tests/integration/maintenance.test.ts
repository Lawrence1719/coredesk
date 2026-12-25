import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { auditLog, businessEventDelivery, schedulerStep } from "@templates/db/schema"
import { dispatchPending, emit, subscribe } from "@templates/events"
import { createForm, setFormStatus } from "@templates/forms"
import { eq, sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { submitFormAction } from "@/app/actions/forms"
import { setMaintenance } from "@/app/actions/maintenance"
import { getUnreadCount } from "@/app/actions/notifications"
import { dispatchIntegrations } from "@/lib/integrations/delivery"
import { getMaintenance, readWindow } from "@/lib/maintenance"
import { schedulerStatus, trackStep } from "@/lib/scheduler"
import { addMember, newOrgOwner } from "../setup/client"

const pause = { revision: null, minutes: 15, reason: "Count stock" }
const resume = (revision: string | null) => ({ revision, minutes: 0, reason: "" })

it("enforces the window and audit rules even for direct SQL", async () => {
  const c = await db.$client.reserve()
  try {
    await c
      .unsafe(readFileSync(new URL("../sql/maintenance.sql", import.meta.url), "utf8"))
      .simple()
  } finally {
    await c`rollback`
    c.release()
  }
})

it("rejects admins, switched businesses, invalid windows, concurrent and stale decisions", async () => {
  const user = await newOrgOwner()
  const { orgId } = user
  const admin = await addMember(user, "admin")
  admin.client.asCurrentRequest()
  expect(await getMaintenance()).toBeNull()
  expect((await setMaintenance(orgId, pause)).ok).toBe(false)
  user.client.asCurrentRequest()
  expect((await setMaintenance(randomUUID(), pause)).ok).toBe(false)
  expect((await setMaintenance(orgId, { ...pause, minutes: 480 })).ok).toBe(false)
  expect((await setMaintenance(orgId, { ...pause, reason: " " })).ok).toBe(false)
  expect((await getMaintenance())?.state.active).toBe(false)
  const results = await Promise.all([setMaintenance(orgId, pause), setMaintenance(orgId, pause)])
  expect(results.filter((r) => r.ok)).toHaveLength(1)
  const state = await readWindow(orgId)
  expect(state.active).toBe(true)
  expect((await getUnreadCount()).pause).toBe(state.revision)
  expect(state.remaining).toBeGreaterThan(890000)
  expect((await setMaintenance(orgId, resume(state.revision))).ok).toBe(true)
  const next = await readWindow(orgId)
  expect((await getUnreadCount()).pause).toBeNull()
  expect((await setMaintenance(orgId, { ...pause, revision: next.revision })).ok).toBe(true)
  expect((await setMaintenance(orgId, resume(state.revision))).ok).toBe(false)
  const changes = await db.select().from(auditLog).where(eq(auditLog.orgId, orgId))
  expect(
    changes.filter((c) => c.action.startsWith("maintenance.") && c.actorId === user.id),
  ).toHaveLength(3)
})

it("keeps public errors private and checks duplicates only inside the current business", async () => {
  const user = await newOrgOwner()
  const ctx = { user, orgId: user.orgId }
  const other = await newOrgOwner()
  const example = {
    kind: "company",
    name: "First",
    status: "active",
    email: "inquiry@example.test",
  } as const
  await createCustomer(ctx, example)
  await createCustomer({ user: other, orgId: other.orgId }, example)
  const form = await createForm(ctx)
  await setFormStatus(ctx, form.id, "published")
  user.client.asCurrentRequest()
  expect(
    (await getMaintenance())?.checks.find((c) => c.href === "/contacts/duplicates")?.count,
  ).toBe(0)
  await createCustomer(ctx, { ...example, name: "Second" })
  expect(
    (await getMaintenance())?.checks.find((c) => c.href === "/contacts/duplicates")?.count,
  ).toBe(1)
  expect((await setMaintenance(user.orgId, pause)).ok).toBe(true)
  const send = () => submitFormAction(form.slug, { name: "Visitor", email: "vis@example.test" }, "")
  expect(await send()).toEqual({
    ok: false,
    error: "This business is temporarily paused for maintenance. Please try again later.",
  })
  await createCustomer({ user: other, orgId: other.orgId }, { ...example, name: "Unaffected" })
  expect(
    (await setMaintenance(user.orgId, resume((await readWindow(user.orgId)).revision))).ok,
  ).toBe(true)
  expect((await send()).ok).toBe(true)
})

it("does not spend an event retry while paused, even for an already selected event", async () => {
  const user = await newOrgOwner()
  const { orgId } = user
  user.client.asCurrentRequest()
  const eventId = await emit(db, {
    orgId,
    type: "stock.low",
    payload: { productId: randomUUID(), onHand: 0, reorderPoint: 1 },
  })
  const subscriber = "maintenance.test"
  subscribe(subscriber, "stock.low", async () => {})
  const dispatch = () => dispatchPending({ orgId, subscriberNames: [subscriber] })
  expect((await setMaintenance(orgId, pause)).ok).toBe(true)
  expect(await dispatch()).toEqual({ done: 0, failed: 0 })
  expect(
    await db
      .insert(businessEventDelivery)
      .values({ eventId: eventId!, subscriber, status: "running" })
      .returning(),
  ).toHaveLength(0)
  await setMaintenance(orgId, resume((await readWindow(orgId)).revision))
  expect(await dispatch()).toEqual({ done: 1, failed: 0 })
})

it("distinguishes missing, failed, interrupted and overdue sweeps without exposing provider data", async () => {
  const status = async () => (await schedulerStatus()).find((j) => j.key === "events")
  await db.delete(schedulerStep).where(eq(schedulerStep.step, "events"))
  expect((await status())?.status).toBe("Not observed")
  await expect(
    trackStep("events", async () => {
      throw Error("private details")
    }),
  ).rejects.toThrow("private details")
  expect((await status())?.status).toBe("Failed")
  expect(JSON.stringify(await status())).not.toContain("private details")
  await trackStep("events", async () => {
    expect((await status())?.status).toBe("Running")
    await db
      .update(schedulerStep)
      .set({ startedAt: sql`now()-interval '16 minutes'` })
      .where(eq(schedulerStep.step, "events"))
    expect((await status())?.status).toBe("No finish recorded")
  })
  expect((await status())?.status).toBe("Finished")
  await db
    .update(schedulerStep)
    .set({ startedAt: sql`now()-interval '27 hours'` })
    .where(eq(schedulerStep.step, "events"))
  expect((await status())?.status).toBe("Overdue")
})

it("does not replace the latest job outcome when an older run finishes late", async () => {
  await trackStep("ai", async () => {
    await expect(
      trackStep("ai", async () => {
        throw Error("newer failure")
      }),
    ).rejects.toThrow("newer failure")
  })
  expect((await schedulerStatus()).find((j) => j.key === "ai")?.status).toBe("Failed")
})

it("isolates delivery warnings and preserves a failed webhook during a pause", async () => {
  const other = await newOrgOwner()
  const user = await newOrgOwner()
  const { orgId } = user
  await db.execute(sql`insert into connected_app(org_id,name,created_by,kind,scopes,target)
 values(${orgId},'Warehouse',${user.id},'webhook',array['stock.low'],'Test')`)
  const id = await emit(db, {
    orgId,
    type: "stock.low",
    payload: { productId: randomUUID(), onHand: 0, reorderPoint: 2 },
  })
  await db.execute(
    sql`update integration_delivery set attempts=1,status='failed',next_at=now() where event_id=${id}`,
  )
  user.client.asCurrentRequest()
  expect((await setMaintenance(orgId, pause)).ok).toBe(true)
  expect(await dispatchIntegrations(orgId)).toEqual({ done: 0, failed: 0 })
  const [row] = await db.execute(
    sql`select attempts,status from integration_delivery where event_id=${id}`,
  )
  expect(row).toMatchObject({ attempts: 1, status: "failed" })
  const count = async () =>
    (await getMaintenance())?.health.find((r) => r.href === "/settings/integrations")?.count
  expect(await count()).toBe(1)
  other.client.asCurrentRequest()
  expect(await count()).toBe(0)
})
