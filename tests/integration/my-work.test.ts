import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { createRule, decide, ReviewPending } from "@templates/approvals"
import { addDays, today } from "@templates/core"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { approvalRequest } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createEmployee, decideLeave, requestLeave, saveLeaveType } from "@templates/hr"
import { countStock, createLocation, createProduct } from "@templates/inventory"
import { createTask, setTaskStatus } from "@templates/tasks"
import { expect, it } from "vitest"
import { loadMyWork } from "@/lib/my-work"
import { addMember, newOrgOwner } from "../setup/client"

it("orders only my open tasks in business time, searches and pages after authorization", async () => {
  const user = await newOrgOwner("Store")
  const ctx = { orgId: user.orgId, user }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, {
    modules: planModules(["tasks"]).modules,
    business: { timeZone: "Asia/Manila" },
  })
  const day = today("Asia/Manila")
  const add = (title: string, dueOn?: string) =>
    createTask(ctx, { title, assigneeId: user.id, dueOn })
  await add("Later", addDays(day, 1))
  const due = await add("Cash reconciliation", day)
  await add("Late", addDays(day, -1))
  const done = await add("Closed")
  await setTaskStatus(ctx, done.id, "done")
  await createTask(ctx, { title: "Not mine", assigneeId: staff.id })
  for (let i = 0; i < 19; i++) await add("Other " + i)
  user.client.asCurrentRequest()
  const first = await loadMyWork({ type: "bad", page: "-3" })
  expect(first.counts).toEqual({ all: 22, tasks: 22, review: 0, complete: 0 })
  expect(first.rows.slice(0, 3).map((r) => r.title)).toEqual([
    "Late",
    "Cash reconciliation",
    "Later",
  ])
  expect(first.rows[1]).toMatchObject({ href: "/tasks/" + due.id, when: "Due today" })
  expect((await loadMyWork({ page: "999" })).rows).toHaveLength(2)
  expect((await loadMyWork({ q: "  caSH  ", type: "tasks" })).rows.map((r) => r.title)).toEqual([
    "Cash reconciliation",
  ])
  expect((await loadMyWork({ q: "Not mine" })).rows).toEqual([])
  const next = await user.client.call("/organization/create", {
    name: "Second shop",
    slug: "shop-" + randomUUID(),
  })
  await user.client.call("/organization/set-active", { organizationId: next.data.id })
  user.client.asCurrentRequest()
  expect((await loadMyWork()).total).toBe(0)
  await user.client.call("/organization/set-active", { organizationId: user.orgId })
  user.client.asCurrentRequest()
  expect((await loadMyWork()).total).toBe(22)
  await setFeatures(ctx, { modules: { tasks: false } })
  expect((await loadMyWork()).counts.all).toBe(0)
})

it("shows the current reviewer beyond 200 unrelated requests and follows the next decision", async () => {
  const owner = await newOrgOwner("Studio")
  const orgId = owner.orgId
  const staff = await addMember(owner, "member")
  const admin = await addMember(owner, "admin")
  const step = (id: string) => ({
    approverType: "user" as const,
    approverUserId: id,
    approverRole: null,
  })
  const base = {
    orgId,
    docType: "expense" as const,
    amountCents: 100,
    currency: "USD",
    link: "/expenses",
    requesterId: staff.id,
  }
  await db.insert(approvalRequest).values(
    Array.from({ length: 201 }, () => ({
      ...base,
      docId: randomUUID(),
      title: "Someone else's review",
      steps: [step(admin.id)],
      createdAt: new Date("2025-01-01"),
    })),
  )
  const [last] = await db
    .insert(approvalRequest)
    .values({
      ...base,
      docId: randomUUID(),
      title: "Travel",
      steps: [step(owner.id), step(admin.id)],
    })
    .returning()
  owner.client.asCurrentRequest()
  const queue = await loadMyWork()
  expect(queue.rows.map((r) => r.href)).toEqual(["/approvals#review-" + last!.id])
  await decide({ orgId, user: owner }, last!.id, { approved: true })
  expect((await loadMyWork()).rows).toEqual([])
  admin.client.asCurrentRequest()
  expect((await loadMyWork({ q: "Travel" })).rows[0]?.title).toBe("Travel")
  await setFeatures({ orgId, user: owner }, { modules: { expenses: false } })
  expect((await loadMyWork()).counts.all).toBe(0)
})

it("routes HR decisions to HR without exposing reasons, own leave or finished requests", async () => {
  const owner = await newOrgOwner("Studio")
  const ctx = { orgId: owner.orgId, user: owner }
  const staff = await addMember(owner, "member")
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
  expect((await loadMyWork()).rows).toEqual([])
  owner.client.asCurrentRequest()
  const view = await loadMyWork({ type: "review" })
  expect(view.rows).toHaveLength(1)
  expect(JSON.stringify(view)).not.toContain("Private detail")
  const row = view.rows[0]!
  expect(row.href).toBe("/hr/leave#leave-" + row.id)
  await decideLeave(ctx, row.id, { approve: true })
  expect((await loadMyWork()).rows).toEqual([])
})

it("keeps my approved count visible even behind twenty newer requests, then removes it after posting", async () => {
  const owner = await newOrgOwner("Outlet")
  const ctx = { orgId: owner.orgId, user: owner }
  const admin = await addMember(owner, "admin")
  const item = await createProduct(ctx, {
    name: "Milk",
    sku: "MLK",
    price: "5",
    cost: "2",
    currency: "USD",
    unit: "pc",
  })
  await createRule(ctx, {
    docType: "stock_variance",
    name: "Review counts",
    steps: [{ approverType: "user", approverUserId: admin.id }],
  })
  async function request(i: number) {
    const loc = await createLocation(ctx, { name: "Shelf " + i })
    const input = { locationId: loc.id, counted: "4" }
    try {
      await countStock(ctx, item.id, input)
    } catch (e) {
      if (e instanceof ReviewPending) return { id: e.requestId, input }
      throw e
    }
    throw new Error("Missing review")
  }
  const first = await request(0)
  await decide({ ...ctx, user: admin }, first.id, { approved: true })
  for (let i = 1; i <= 20; i++) await request(i)
  owner.client.asCurrentRequest()
  const view = await loadMyWork({ type: "complete" })
  expect(view.rows.map((r) => r.href)).toEqual(["/approvals#complete-" + first.id])
  await countStock(ctx, item.id, first.input, first.id)
  expect((await loadMyWork()).counts.complete).toBe(0)
})
