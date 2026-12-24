import { randomUUID } from "node:crypto"
import { decide } from "@templates/approvals"
import { addDays, today } from "@templates/core"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { approvalRequest, notification } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createEmployee, decideLeave, listLeave, requestLeave, saveLeaveType } from "@templates/hr"
import { createLocation } from "@templates/inventory"
import { devOutbox, notify, unreadCount } from "@templates/notifications"
import { createTask, setTaskStatus } from "@templates/tasks"
import { expect, it } from "vitest"
import {
  loadCenter,
  markCenterRead,
  reminderSettings,
  saveReminder,
} from "@/lib/notification-center"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

it("projects overdue assignments and current reviews without duplicating or completing work", async () => {
  const user = await newOrgOwner("Shop")
  const orgId = user.orgId,
    ctx = { user, orgId }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, {
    modules: planModules(["tasks", "expenses"]).modules,
    business: { timeZone: "Asia/Manila" },
  })
  const day = today("Asia/Manila")
  const late = await createTask(ctx, {
    title: "Late",
    assigneeId: user.id,
    dueOn: addDays(day, -1),
  })
  await createTask(ctx, { title: "Today", assigneeId: user.id, dueOn: day })
  await createTask(ctx, { title: "Someone else", assigneeId: staff.id, dueOn: addDays(day, -1) })
  const [request] = await db
    .insert(approvalRequest)
    .values({
      orgId,
      docType: "expense",
      docId: randomUUID(),
      title: "Travel",
      amountCents: 500,
      currency: "USD",
      link: "/expenses",
      requesterId: staff.id,
      steps: [{ approverType: "user", approverUserId: user.id, approverRole: null }],
    })
    .returning()
  user.client.asCurrentRequest()
  const before = await unreadCount({ userId: user.id, orgId })
  const reminders = async () => (await loadCenter()).reminders.map((r) => [r.kind, r.count])
  expect(await reminders()).toEqual([
    ["overdue", 1],
    ["reviews", 1],
  ])
  expect(await reminders()).toEqual([
    ["overdue", 1],
    ["reviews", 1],
  ])
  expect(await unreadCount({ userId: user.id, orgId })).toBe(before)
  staff.client.asCurrentRequest()
  expect(await reminders()).toEqual([["overdue", 1]])
  user.client.asCurrentRequest()
  await decide(ctx, request!.id, { approved: true })
  expect(await reminders()).toEqual([["overdue", 1]])
  await setTaskStatus(ctx, late.id, "done")
  expect(await reminders()).toEqual([])
})

it("persists reminder controls for only this membership, rejects stale writes and expires on local days", async () => {
  const user = await newOrgOwner("Cafe")
  const ctx = { user, orgId: user.orgId }
  await setFeatures(ctx, {
    modules: planModules(["tasks"]).modules,
    business: { timeZone: "Asia/Manila" },
  })
  await createTask(ctx, { title: "Late", assigneeId: user.id, dueOn: "2025-01-01" })
  user.client.asCurrentRequest()
  const { memberId } = await reminderSettings()
  const now = new Date("2026-12-24T15:59:00Z")
  await saveReminder(memberId, "overdue", "week", now)
  expect((await loadCenter({}, new Date("2026-12-30T15:59:00Z"))).reminders).toHaveLength(0)
  expect((await loadCenter({}, new Date("2026-12-30T16:00:00Z"))).reminders).toHaveLength(1)
  await saveReminder(memberId, "overdue", "tomorrow", now)
  expect((await loadCenter({}, now)).reminders).toHaveLength(0)
  expect((await loadCenter({}, new Date("2026-12-24T16:00:00Z"))).reminders).toHaveLength(1)
  await saveReminder(memberId, "overdue", "off")
  expect((await loadCenter()).reminders).toHaveLength(0)
  await expect(saveReminder(memberId, "overdue", "bad")).rejects.toThrow()
  await expect(saveReminder(memberId, "fake", "show")).rejects.toThrow()
  const org = await user.client.call("/organization/create", {
    name: "Second",
    slug: "org-" + randomUUID(),
  })
  await user.client.call("/organization/set-active", { organizationId: org.data.id })
  user.client.asCurrentRequest()
  await expect(markCenterRead(memberId, "all")).rejects.toThrow()
  await expect(saveReminder(memberId, "overdue", "show")).rejects.toThrow()
  await user.client.call("/organization/set-active", { organizationId: user.orgId })
  user.client.asCurrentRequest()
  expect((await loadCenter()).reminders).toHaveLength(0)
  await saveReminder(memberId, "overdue", "show")
  expect((await loadCenter()).reminders).toHaveLength(1)
  await setFeatures(ctx, { modules: { tasks: false } })
  expect((await loadCenter()).reminders).toHaveLength(0)
  await expect(saveReminder(memberId, "overdue", "off")).rejects.toThrow()
})

it("pages and literally searches authorized history; unread exceptions track read state and access", async () => {
  const user = await newOrgOwner("Store")
  const orgId = user.orgId,
    ctx = { user, orgId }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, { modules: planModules(["inventory"]).modules })
  user.client.asCurrentRequest()
  await db.insert(notification).values(
    Array.from({ length: 101 }, (_, i) => ({
      userId: user.id,
      orgId,
      type: "stock.low",
      title: "Restock " + i,
      body: i === 55 ? "50%_off" : null,
    })),
  )
  await notify({ orgId, to: [staff.id], type: "member.role_changed", title: "Not yours" })
  const first = await loadCenter({ filter: "important" })
  expect(first.reminders).toMatchObject([{ kind: "important", count: 101 }])
  expect(first.items).toHaveLength(20)
  expect((await loadCenter({ filter: "important", page: "999" })).items).toHaveLength(1)
  expect((await loadCenter({ q: "  50%_OFF " })).items.map((i) => i.title)).toEqual(["Restock 55"])
  await markCenterRead(first.memberId, [first.items[0]!.id])
  expect((await loadCenter()).important).toBe(100)
  await setFeatures(ctx, { modules: { inventory: false } })
  const hidden = await loadCenter({ filter: "important" })
  expect(hidden.reminders).toEqual([])
  expect(hidden.items).toEqual([])
  await markCenterRead(first.memberId, "all")
  await setFeatures(ctx, { modules: { inventory: true } })
  expect((await loadCenter()).important).toBe(100)
  await markCenterRead(first.memberId, "all")
  expect((await loadCenter()).reminders).toEqual([])
  expect((await loadCenter({ q: "Restock" })).items).toHaveLength(20)
  expect(await unreadCount({ orgId, userId: staff.id })).toBe(1)
})

it("shows only eligible leave counts, not reasons, and removes them after the decision", async () => {
  const owner = await newOrgOwner("Studio")
  const ctx = { orgId: owner.orgId, user: owner }
  const staff = await addMember(owner, "member")
  await setFeatures(ctx, { modules: planModules(["hr"]).modules })
  const type = await saveLeaveType(ctx, null, { name: "Leave", allowance: "", paid: false })
  for (const user of [owner, staff]) {
    await createEmployee(ctx, {
      name: user.name,
      userId: user.id,
      employmentType: "full_time",
      startDate: "2024-01-01",
    })
    await requestLeave(
      { ...ctx, user },
      {
        leaveTypeId: type.id,
        startDay: "2027-01-06",
        endDay: "2027-01-06",
        reason: "Private detail",
      },
    )
  }
  staff.client.asCurrentRequest()
  expect((await loadCenter()).reminders).toHaveLength(0)
  owner.client.asCurrentRequest()
  const view = await loadCenter()
  expect(view.reminders).toMatchObject([{ kind: "reviews", count: 1 }])
  expect(JSON.stringify(view)).not.toContain("Private detail")
  expect(devOutbox.some((e) => e.to === owner.email && e.text.includes("Private detail"))).toBe(
    false,
  )
  await db.insert(notification).values({
    orgId: ctx.orgId,
    userId: owner.id,
    type: "leave.requested",
    title: "Older request",
    body: "2026-10-01 to 2026-10-03: Private detail",
  })
  expect((await loadCenter({ q: "Private detail" })).items).toHaveLength(0)
  expect((await loadCenter({ q: "Older request" })).items[0]?.body).toBe("2026-10-01 to 2026-10-03")
  const pending = await listLeave(ctx, { status: "pending" })
  await decideLeave(ctx, pending.find((r) => r.employeeUserId === staff.id)!.id, { approve: true })
  expect((await loadCenter()).reminders).toHaveLength(0)
})

it("does not surface business-wide retail alerts to a site-limited admin", async () => {
  const owner = await newOrgOwner("Stores")
  const orgId = owner.orgId,
    ctx = { orgId, user: owner }
  await setFeatures(ctx, { modules: planModules(["inventory"]).modules })
  const admin = await addMember(owner, "admin")
  const location = await createLocation(ctx, { name: "North" })
  await notify({ orgId, to: [admin.id], type: "stock.low", title: "Business-wide stock" })
  admin.client.asCurrentRequest()
  const before = await loadCenter()
  expect(before.important).toBe(1)
  await changeAccess(ctx, {
    type: "profile",
    id: before.memberId,
    revision: 0,
    grants: [{ kind: "location", target: location.id, rights: JOBS["Stock clerk"]! }],
  })
  for (const type of ["stock.low", "pos.cash_variance"] as const) {
    expect(await notify({ orgId, to: [admin.id], type, title: "Hidden" })).toEqual({
      inApp: 0,
      email: 0,
    })
  }
  const restricted = await loadCenter()
  expect(restricted.important).toBe(0)
  expect(restricted.items).toEqual([])
  expect(restricted.unread).toBe(0)
  await markCenterRead(before.memberId, "all")
  expect(await unreadCount({ orgId, userId: admin.id })).toBe(1)
})
