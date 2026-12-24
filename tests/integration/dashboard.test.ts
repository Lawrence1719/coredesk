import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { createRule, decide } from "@templates/approvals"
import { formatMoney } from "@templates/core"
import { planModules } from "@templates/core/modules"
import { createCustomer, createDeal } from "@templates/crm"
import { db } from "@templates/db"
import { member, posSettings, workspacePreference } from "@templates/db/schema"
import { submitExpense } from "@templates/expenses"
import { setFeatures } from "@templates/features"
import { createEmployee, requestLeave, saveLeaveType } from "@templates/hr"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import { createDraft, recordPayment, sendInvoice } from "@templates/invoicing"
import { confirmOrder, createOrder } from "@templates/orders"
import { createBill, payBill, submitBill } from "@templates/payables"
import { checkout, openShift, saveRegister } from "@templates/pos"
import { createRequest, createSupplier, submitRequest } from "@templates/purchasing"
import { parseRange } from "@templates/reports"
import { createTask } from "@templates/tasks"
import { eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { GET } from "@/app/(app)/dashboard/export/route"
import { completeReviewAction } from "@/app/actions/approvals"
import { countAction } from "@/app/actions/inventory"
import { defaultLayout } from "@/config/workspace-overview"
import { loadDashboard } from "@/lib/dashboard"
import { loadMyWork } from "@/lib/my-work"
import { changeAccess } from "@/lib/retail-access"
import { type Assignment, JOBS } from "@/lib/retail-rights"
import { loadOverview, saveOverviewLayout } from "@/lib/workspace-overview"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))

const csv = () => GET(new Request("http://localhost/dashboard/export?range=7d"))
async function home(range = parseRange("7d")) {
  return loadDashboard(range)
}
async function shop() {
  const owner = await newOrgOwner("Retail")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, { modules: planModules(["pos", "inventory"]).modules })
  const item = await createProduct(ctx, {
    name: "Milk",
    sku: "ABC",
    currency: "USD",
    price: "4",
    cost: "2",
    unit: "bottle",
    reorderPoint: "3",
  })
  async function site(name: string, quantity: string) {
    const location = await createLocation(ctx, { name })
    const till = await saveRegister(ctx, null, { name, locationId: location.id })
    await receiveStock(ctx, item.id, { locationId: location.id, quantity })
    return { location, till }
  }
  const north = await site("North", "3"),
    south = await site("South", "10")
  async function staff(kind: Assignment["kind"], target: string, job: string) {
    const user = await addMember(owner, "member")
    let revision = 0
    async function assign(grants: Assignment[]) {
      await changeAccess(ctx, { type: "profile", id: user.memberId, revision, grants })
      revision++
    }
    await assign([{ kind, target, rights: JOBS[job]! }])
    user.client.asCurrentRequest()
    return { orgId: owner.orgId, user, assign }
  }
  return { ctx, north, south, item, staff }
}

it("does not export team or invitation totals to ordinary staff", async () => {
  const owner = await newOrgOwner()
  const admin = await home()
  expect(admin.metrics.map((m) => m.id)).toEqual(
    expect.arrayContaining(["members", "invites", "activity"]),
  )
  expect(admin.breakdowns).toHaveLength(2)
  await addMember(owner, "member")
  const body = await (await csv()).text()
  expect(body).not.toMatch(/"Members"|"New members"|"Invitations sent"|"Activity"/)
  expect(body).toContain("My expenses")
})

it("uses the same register scope for both periods, shortcuts and CSV; removal fails closed", async () => {
  const { ctx, north, south, item, staff } = await shop()
  const cashier = await staff("register", north.till.id, "Cashier")
  for (const [actor, register] of [
    [ctx, south.till],
    [cashier, north.till],
  ] as const) {
    await openShift(actor, register.id, { openingFloat: "0" })
    await checkout(actor, {
      registerId: register.id,
      clientKey: randomUUID(),
      lines: [{ productId: item.id, quantity: "1" }],
      payments: [{ tender: "cash", amount: "4" }],
    })
  }
  const desk = await home()
  expect(desk.metrics.map((m) => [m.id, m.value])).toEqual([
    ["sales", 1],
    ["shifts", 1],
  ])
  expect(desk.money).toBeNull()
  expect(desk.recent).toEqual([])
  expect(desk.shortcuts.map((s) => s.href)).toContain("/pos/till/" + north.till.id)
  expect(JSON.stringify(desk)).not.toMatch(/South|inventory|settings\/setup/)
  const later = await home(parseRange("7d", new Date(Date.now() + 7 * 86400000)))
  expect(later.metrics[0]).toMatchObject({ value: 0, previous: 1 })
  const res = await csv()
  expect(res.headers.get("cache-control")).toBe("no-store")
  const lines = (await res.text()).split("\n")
  expect(lines).toHaveLength(9)
  expect(lines.at(-1)).toBe('"total","1","1"')
  ctx.user.client.asCurrentRequest()
  const owner = await home()
  expect(owner.metrics.find((m) => m.id === "sales")?.value).toBe(2)
  expect(owner.metrics.find((m) => m.id === "members")?.value).toBe(2)
  expect(owner.alerts.some((a) => a.href === "/settings/setup")).toBe(true)
  expect(owner.shortcuts.map((s) => s.href)).not.toContain("/customers")
  await cashier.assign([])
  cashier.user.client.asCurrentRequest()
  expect((await home()).metrics).toEqual([])
  expect((await csv()).status).toBe(403)
})

it("separates live stock alerts, review and completion, and drops disabled work", async () => {
  const { ctx, north, south, item, staff } = await shop()
  const clerk = await staff("location", north.location.id, "Stock clerk")
  const reviewer = await staff("location", north.location.id, "Inventory controller")
  const operator = await staff("location", north.location.id, "Count operator")
  const other = await staff("location", south.location.id, "Inventory controller")
  await createRule(ctx, {
    name: "Count",
    docType: "stock_variance",
    steps: [{ approverType: "role", approverRole: "assigned" }],
  })
  clerk.user.client.asCurrentRequest()
  const request = await countAction(item.id, { locationId: north.location.id, counted: "2" })
  if (!request.ok || !request.pendingReview) throw new Error(JSON.stringify(request))
  const current = async (actor: typeof clerk) => {
    actor.user.client.asCurrentRequest()
    const desk = await home()
    return desk.alerts.map((a) => a.href)
  }
  expect((await home()).metrics.map((m) => [m.id, m.value])).toEqual([["movements", 1]])
  expect(await current(clerk)).toEqual(["/inventory?stock=low"])
  expect(await current(other)).toEqual([])
  expect((await loadMyWork()).rows).toEqual([])
  expect(await current(reviewer)).toContain("/approvals#review")
  expect((await loadMyWork()).rows.map((r) => r.href)).toEqual([
    "/approvals#review-" + request.pendingReview,
  ])
  expect((await loadOverview("inventory")).approvals).toMatchObject({ review: 1, execution: 0 })
  expect(await current(operator)).not.toContain("/approvals#complete")
  await decide(reviewer, request.pendingReview, { approved: true })
  expect(await current(reviewer)).not.toContain("/approvals#review")
  expect(await current(operator)).toContain("/approvals#complete")
  expect((await loadMyWork()).rows.map((r) => r.href)).toEqual([
    "/approvals#complete-" + request.pendingReview,
  ])
  await clerk.assign([])
  expect((await loadMyWork()).rows).toEqual([])
  await clerk.assign([
    { kind: "location", target: north.location.id, rights: JOBS["Stock clerk"]! },
  ])
  operator.user.client.asCurrentRequest()
  expect((await loadOverview("inventory")).approvals).toMatchObject({ review: 0, execution: 1 })
  expect((await completeReviewAction(request.pendingReview)).ok).toBe(true)
  expect(await current(operator)).not.toContain("/approvals#complete")
  await setFeatures(ctx, { modules: { inventory: false } })
  expect(await current(operator)).toEqual([])
  expect((await home()).shortcuts.some((s) => s.href.startsWith("/inventory"))).toBe(false)
  expect((await csv()).status).toBe(403)
})

it("keeps personal leave and tasks separate from HR decisions and staff counts", async () => {
  const owner = await newOrgOwner("Studio")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, { modules: planModules(["hr", "tasks"]).modules })
  const staff = await addMember(owner, "member")
  const leave = await saveLeaveType(ctx, null, { name: "Unpaid", allowance: "", paid: false })
  for (const user of [owner, staff]) {
    await createEmployee(ctx, {
      name: user.name,
      userId: user.id,
      employmentType: "full_time",
      startDate: "2025-01-01",
    })
    await requestLeave(
      { orgId: owner.orgId, user },
      { leaveTypeId: leave.id, startDay: "2027-01-06", endDay: "2027-01-06" },
    )
  }
  await createTask(ctx, { title: "Order supplies", assigneeId: staff.id, dueOn: "2020-01-01" })
  await createTask(ctx, { title: "Open studio", assigneeId: staff.id })
  staff.client.asCurrentRequest()
  const self = await loadOverview("hr")
  expect(self.work?.rows).toHaveLength(1)
  expect(self.approvals).toBeNull()
  expect(JSON.stringify(self)).not.toMatch(/hr\/leave|hr\/time|New staff records/)
  const personal = await home()
  expect(personal.alerts.map((a) => [a.href, a.count])).toEqual([["/tasks", 1]])
  expect(personal.metrics.map((m) => [m.id, m.value])).toEqual([
    ["tasks", 2],
    ["myTime", 1],
  ])
  expect(personal.shortcuts.map((s) => s.href)).toContain("/hr/me")
  expect(await (await csv()).text()).not.toMatch(/New staff|Members|Invitations|Stock movements/)
  owner.client.asCurrentRequest()
  const admin = await home()
  const hr = await loadOverview("hr")
  expect(hr.approvals?.review).toBe(1)
  expect(hr.metrics?.find((m) => m.id === "hr")?.value).toBe(2)
  expect(admin.alerts.filter((a) => a.href === "/hr/leave")).toMatchObject([{ count: 1 }])
  expect(admin.metrics.find((m) => m.id === "hr")?.value).toBe(2)
  expect(admin.metrics.find((m) => m.id === "tasks")?.value).toBe(0)
  expect(admin.alerts.find((a) => a.href === "/tasks")).toBeUndefined()
  await setFeatures(ctx, { modules: { hr: false } })
  expect((await home()).alerts.some((a) => a.href.startsWith("/hr"))).toBe(false)
  expect(await (await csv()).text()).not.toMatch(/New staff|My leave/)
})

it("stores a validated personal layout per membership and workspace, not a new access grant", async () => {
  const { ctx, north, staff } = await shop()
  const cashier = await staff("register", north.till.id, "Cashier")
  const original = await loadOverview("pos")
  expect(original.layout).toEqual(defaultLayout)
  const custom = {
    ...defaultLayout,
    range: "7d" as const,
    order: [...defaultLayout.order].reverse(),
    hidden: ["recent", "summary"] as const,
  }
  const save = (layout: unknown, memberId = original.memberId) =>
    saveOverviewLayout("pos", memberId, layout)
  expect(await save(custom)).toMatchObject({ ok: true })
  const saved = await loadOverview("pos")
  expect(saved.layout).toEqual(custom)
  expect(saved.range.preset).toBe("7d")
  expect(saved.summary).toBeNull()
  expect(saved.recent).toBeNull()
  expect((await loadOverview("pos", "30d")).range.preset).toBe("30d")
  expect((await loadOverview("pos")).range.preset).toBe("7d")
  for (const invalid of [
    { ...custom, range: "all" },
    { ...custom, hidden: custom.order },
    { ...custom, hidden: ["summary", "summary"] },
    { ...custom, order: ["summary", "summary", ...custom.order.slice(2)] },
    { ...custom, allowed: ["/settings"] },
    { ...custom, order: ["admin"] },
  ]) {
    expect(await save(invalid)).toMatchObject({ ok: false })
  }
  expect(await saveOverviewLayout("inventory", original.memberId, custom)).toMatchObject({
    ok: false,
  })
  expect(await saveOverviewLayout("constructor", original.memberId, custom)).toMatchObject({
    ok: false,
  })
  await expect(loadOverview("inventory")).rejects.toMatchObject({ status: 403 })
  ctx.user.client.asCurrentRequest()
  expect(await save(custom)).toMatchObject({ ok: false })
  const owner = await loadOverview("pos")
  expect(owner.layout).toEqual(defaultLayout)
  expect(await save(custom, owner.memberId)).toMatchObject({ ok: true })
  expect((await loadOverview("inventory")).layout).toEqual(defaultLayout)
  expect(await save(defaultLayout, owner.memberId)).toMatchObject({ ok: true })
  expect((await loadOverview("pos")).layout).toEqual(defaultLayout)
  await cashier.assign([])
  cashier.user.client.asCurrentRequest()
  expect(await save(custom)).toMatchObject({ ok: false })
  await expect(loadOverview("pos")).rejects.toMatchObject({ status: 403 })
})

it("limits workspace totals, links, activity and trends to the current site and module", async () => {
  const { ctx, north, south, staff, item } = await shop()
  const clerk = await staff("location", north.location.id, "Stock clerk")
  const stock = await loadOverview("inventory")
  expect(stock.summary?.map((s) => s.value)).toEqual(["1", "1", "0"])
  expect(stock.work?.rows[0]?.href).toBe("/inventory/" + item.id)
  expect(stock.recent?.rows).toHaveLength(1)
  expect(stock.metrics?.[0]).toMatchObject({ id: "movements", value: 1 })
  expect(JSON.stringify(stock)).not.toMatch(/South|\/pos\/|\/inventory\/new/)
  const cashier = await staff("register", north.till.id, "Cashier")
  for (const [actor, register] of [
    [cashier, north.till],
    [ctx, south.till],
  ] as const) {
    await openShift(actor, register.id, { openingFloat: "0" })
    await checkout(actor, {
      registerId: register.id,
      clientKey: randomUUID(),
      lines: [{ productId: item.id, quantity: "1" }],
      payments: [{ tender: "cash", amount: "4" }],
    })
  }
  const till = await loadOverview("pos")
  expect(till.work?.rows[0]?.href).toBe("/pos/till/" + north.till.id)
  expect(till.recent?.rows).toHaveLength(1)
  expect(till.metrics?.map((m) => m.value)).toEqual([1, 1])
  expect(till.summary?.[0]?.value).toBe("1")
  expect(JSON.stringify(till)).not.toMatch(/South|\/inventory|\/pos\/setup/)
  const viewer = await staff("register", north.till.id, "Shift supervisor")
  expect(JSON.stringify(await loadOverview("pos"))).not.toContain("/pos/till/")
  await setFeatures(ctx, { modules: { inventory: false } })
  viewer.user.client.asCurrentRequest()
  expect((await loadOverview("pos")).metrics?.[0]?.value).toBe(1)
  clerk.user.client.asCurrentRequest()
  await expect(loadOverview("inventory")).rejects.toMatchObject({ status: 403 })
  expect(await saveOverviewLayout("inventory", stock.memberId, defaultLayout)).toMatchObject({
    ok: false,
  })
})

it("does not initialize POS on read; rejects stale saves after changing business and cleans up removed memberships", async () => {
  const owner = await newOrgOwner("Counter")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, { modules: planModules(["pos"]).modules })
  const prefs = () =>
    db.select().from(workspacePreference).where(eq(workspacePreference.memberId, first.memberId))
  const first = await loadOverview("pos")
  expect(first.summary?.[0]?.value).toBe("0")
  expect(first.work?.rows).toHaveLength(0)
  expect(
    await db.select().from(posSettings).where(eq(posSettings.orgId, owner.orgId)),
  ).toHaveLength(0)
  const custom = { ...defaultLayout, range: "90d" }
  expect(await saveOverviewLayout("pos", first.memberId, custom)).toMatchObject({ ok: true })
  const next = await owner.client.call("/organization/create", {
    name: "Store two",
    slug: "store-" + randomUUID(),
  })
  await owner.client.call("/organization/set-active", { organizationId: next.data.id })
  owner.client.asCurrentRequest()
  expect((await loadOverview("pos")).layout).toEqual(defaultLayout)
  expect(await saveOverviewLayout("pos", first.memberId, defaultLayout)).toMatchObject({
    ok: false,
  })
  expect((await prefs())[0]?.layout).toEqual(custom)
  await owner.client.call("/organization/set-active", { organizationId: owner.orgId })
  owner.client.asCurrentRequest()
  expect((await loadOverview("pos")).range.preset).toBe("90d")
  await db
    .update(workspacePreference)
    .set({ layout: { order: ["invalid"] } })
    .where(eq(workspacePreference.memberId, first.memberId))
  expect((await loadOverview("pos")).layout).toEqual(defaultLayout)
  const staff = await addMember(owner, "member")
  const personal = await loadOverview("pos")
  expect(await saveOverviewLayout("pos", personal.memberId, custom)).toMatchObject({ ok: true })
  await db.delete(member).where(eq(member.id, staff.memberId))
  expect(
    await db
      .select()
      .from(workspacePreference)
      .where(eq(workspacePreference.memberId, staff.memberId)),
  ).toHaveLength(0)
})

it("derives Sales from CRM or Orders and drops disabled records and stale saves", async () => {
  const owner = await newOrgOwner("Studio")
  const ctx = { orgId: owner.orgId, user: owner }
  const modules = async (...keys: string[]) =>
    setFeatures(ctx, { modules: planModules(keys).modules })
  await modules("crm")
  const c = await createCustomer(ctx, { kind: "company", status: "lead", name: "Harbor Books" })
  await createDeal(ctx, c.id, {
    title: "Summer launch",
    stage: "new",
    currency: "PHP",
    value: "2400",
  })
  const sales = await loadOverview("sales")
  expect(sales.work?.rows.map((r) => r.title)).toContain("Summer launch")
  expect(sales.metrics?.map((m) => m.id)).toEqual(["customers", "deals"])
  expect(sales.layout.order).not.toContain("approvals")
  expect(
    await saveOverviewLayout("sales", sales.memberId, {
      ...sales.layout,
      hidden: ["recent"],
      range: "7d",
    }),
  ).toMatchObject({ ok: true })
  await modules("orders")
  const orders = await loadOverview("sales")
  expect(orders.metrics?.map((m) => m.id)).toEqual(["orders"])
  expect(orders.recent).toBeNull()
  expect(orders.range.preset).toBe("7d")
  expect(JSON.stringify(orders)).not.toMatch(/Harbor Books|Summer launch|\/deals|\/customers/)
  await modules("hr")
  await expect(loadOverview("sales")).rejects.toMatchObject({ status: 403 })
  expect(await saveOverviewLayout("sales", sales.memberId, sales.layout)).toMatchObject({
    ok: false,
  })
})

it("keeps Finance private for submitters and works with each source independently", async () => {
  const owner = await newOrgOwner("Design")
  const ctx = { orgId: owner.orgId, user: owner }
  const staff = await addMember(owner, "member")
  const choose = async (...keys: string[]) =>
    setFeatures(ctx, { modules: planModules(keys).modules })
  await choose("expenses")
  const input = {
    spentOn: "2026-12-01",
    currency: "USD",
    paidVia: "card",
    amount: "30",
    category: "Meals",
  }
  await submitExpense(ctx, { ...input, description: "Owner only" })
  await submitExpense({ orgId: owner.orgId, user: staff }, { ...input, description: "Team meal" })
  staff.client.asCurrentRequest()
  const mine = await loadOverview("finance")
  expect(mine.recent?.rows.map((r) => r.title)).toEqual(["Team meal"])
  expect(mine.metrics?.map((m) => m.value)).toEqual([1])
  expect(JSON.stringify(mine)).not.toMatch(/Owner only|payables|invoices/)
  owner.client.asCurrentRequest()
  expect((await loadOverview("finance")).recent?.rows).toHaveLength(2)
  await choose("payables")
  expect((await loadOverview("finance")).metrics?.map((m) => m.id)).toEqual(["payables"])
  staff.client.asCurrentRequest()
  await expect(loadOverview("finance")).rejects.toMatchObject({ status: 403 })
  await choose("invoicing")
  const invoices = await loadOverview("finance")
  expect(invoices.metrics?.map((m) => m.id)).toEqual(["invoicing"])
  expect(invoices.approvals).toBeNull()
  expect(JSON.stringify(invoices)).not.toMatch(/Team meal|Owner only|payables|expenses/)
})

it("shows Purchasing requests without making a pending status an approval grant", async () => {
  const owner = await newOrgOwner("Kitchen")
  const ctx = { orgId: owner.orgId, user: owner }
  const p = await createProduct(ctx, {
    sku: "R1",
    name: "Rice",
    unit: "bag",
    price: "7",
    cost: "3",
    currency: "USD",
  })
  const staff = await addMember(owner, "member")
  const actor = { orgId: owner.orgId, user: staff }
  await createRule(ctx, {
    name: "Review purchases",
    docType: "purchase_requisition",
    steps: [{ approverType: "user", approverUserId: owner.id }],
  })
  const r = await createRequest(actor, {
    title: "Kitchen restock",
    currency: "USD",
    lines: [{ productId: p.id, quantity: "4" }],
  })
  await submitRequest(actor, r.id, { canManage: false })
  staff.client.asCurrentRequest()
  const desk = await loadOverview("purchasing")
  expect(desk.recent?.rows[0]?.href).toBe("/purchasing/requests/" + r.id)
  expect(desk.approvals?.review).toBe(0)
  expect(desk.metrics?.find((m) => m.id === "requisitions")?.value).toBe(1)
  owner.client.asCurrentRequest()
  expect((await loadOverview("purchasing")).approvals?.review).toBe(1)
  expect((await loadOverview("finance")).approvals?.review).toBe(0)
})

it("separates open balances from original amounts and keeps orders in Sales", async () => {
  const owner = await newOrgOwner("Books")
  const ctx = { orgId: owner.orgId, user: owner }
  const c = await createCustomer(ctx, { kind: "company", name: "Bookshop", status: "active" })
  const location = await createLocation(ctx, { name: "Warehouse" })
  const lines = [{ description: "Delivery", quantity: "1", unitPrice: "150" }]
  const order = await createOrder(ctx, {
    customerId: c.id,
    orderDate: "2026-11-01",
    locationId: location.id,
    currency: "USD",
    lines,
  })
  await confirmOrder(ctx, order.id)
  const draft = await createDraft(ctx, "invoice", {
    customerId: c.id,
    issueDate: "2026-11-01",
    dueOn: "2026-12-01",
    currency: "USD",
    lines,
  })
  await sendInvoice(ctx, draft.id)
  await recordPayment(ctx, draft.id, { amount: "40", paidOn: "2026-11-03", method: "cash" })
  const supplier = await createSupplier(ctx, {
    name: "Paper Co",
    currency: "PHP",
    paymentTermsDays: 30,
    leadTimeDays: 3,
  })
  const bill = await createBill(ctx, {
    supplierId: supplier.id,
    supplierRef: "P1",
    billDate: "2026-11-04",
    currency: "PHP",
    lines: [{ description: "Paper", quantity: "1", unitCost: "25" }],
  })
  await submitBill(ctx, bill.id)
  await payBill(ctx, bill.id, { amount: "5", paidOn: "2026-11-05", method: "bank_transfer" })
  const sales = await loadOverview("sales")
  expect(sales.work?.rows.map((r) => r.id)).toEqual([order.id])
  const finance = await loadOverview("finance")
  expect(finance.work?.rows.map((r) => r.value)).toEqual([
    formatMoney(11000, "USD"),
    formatMoney(2000, "PHP"),
  ])
  expect(finance.recent?.rows.map((r) => r.value)).toEqual([
    formatMoney(2500, "PHP"),
    formatMoney(15000, "USD"),
  ])
})
