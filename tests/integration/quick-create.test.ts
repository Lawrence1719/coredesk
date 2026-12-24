import { createRule } from "@templates/approvals"
import { today } from "@templates/core"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { expense, invoice, task } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { createCustomerAction, updateCustomerAction } from "@/app/actions/crm"
import { submitExpenseAction } from "@/app/actions/expenses"
import { saveProductAction } from "@/app/actions/inventory"
import { saveDraftAction } from "@/app/actions/invoicing"
import { loadQuickForm, loadRecordEditor } from "@/app/actions/quick-create"
import { createTaskAction } from "@/app/actions/tasks"
import { quickChoices } from "@/lib/quick-create"
import { changeAccess } from "@/lib/retail-access"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn(), flushEvents: vi.fn() }))

const modules = planModules(["crm", "inventory", "invoicing", "expenses", "tasks"]).modules
const product = { sku: "MILK", name: "Milk", price: "4", unit: "box", currency: "USD" as const }
const claim = {
  amount: "15",
  category: "Travel",
  description: "Train",
  currency: "USD" as const,
  spentOn: "2026-12-23",
  paidVia: "card" as const,
}

it("offers only usable actions, guards direct form loads, and honors site restrictions and module changes", async () => {
  const user = await newOrgOwner("Cafe")
  const orgId = user.orgId,
    ctx = { orgId, user }
  const staff = await addMember(user, "member")
  const admin = await addMember(user, "admin")
  await setFeatures(ctx, { modules, business: { currency: "PHP", timeZone: "Asia/Manila" } })
  user.client.asCurrentRequest()
  expect(await quickChoices()).toEqual(["customer", "product", "invoice", "expense", "task"])
  expect(await loadQuickForm(orgId, "product")).toMatchObject({
    kind: "product",
    props: { initial: { currency: "PHP" } },
  })
  expect(await loadQuickForm(orgId, "expense")).toMatchObject({
    kind: "expense",
    props: { currency: "PHP", spentOn: today("Asia/Manila") },
  })
  expect(await loadQuickForm(orgId, "bad")).toEqual({ kind: "denied" })
  staff.client.asCurrentRequest()
  expect(await quickChoices()).toEqual(["customer", "invoice", "expense", "task"])
  expect(await loadQuickForm(orgId, "product")).toEqual({ kind: "denied" })
  expect((await saveProductAction(null, product, orgId)).ok).toBe(false)
  admin.client.asCurrentRequest()
  expect(await quickChoices()).toContain("product")
  await changeAccess(ctx, { type: "profile", id: admin.memberId, revision: 0, grants: [] })
  expect(await quickChoices()).not.toContain("product")
  expect((await saveProductAction(null, product, orgId)).ok).toBe(false)
  user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: planModules(["inventory", "pos"]).modules })
  expect(await quickChoices()).toEqual(["product"])
  expect(await loadQuickForm(orgId, "task")).toEqual({ kind: "denied" })
  expect((await createTaskAction({ title: "Blocked" }, orgId)).ok).toBe(false)
  staff.client.asCurrentRequest()
  expect(await quickChoices()).toEqual([])
})

it("rejects an open form after changing businesses for all five writers", async () => {
  const user = await newOrgOwner("Shop")
  const orgId = user.orgId
  const next = await user.client.call("/organization/create", {
    name: "Second",
    slug: "shop-" + crypto.randomUUID(),
  })
  await user.client.call("/organization/set-active", { organizationId: next.data.id })
  user.client.asCurrentRequest()
  await setFeatures({ orgId: next.data.id, user }, { modules })
  expect(await loadQuickForm(orgId, "customer")).toEqual({ kind: "denied" })
  const attempts = await Promise.all([
    createTaskAction({ title: "Wrong shop" }, orgId),
    saveProductAction(null, product, orgId),
    createCustomerAction({ name: "Acme", kind: "company", status: "active" }, orgId),
    submitExpenseAction(claim, orgId),
    saveDraftAction(
      null,
      "invoice",
      {
        customerId: crypto.randomUUID(),
        currency: "USD",
        issueDate: "2026-12-23",
        dueOn: "2027-01-23",
        lines: [{ description: "Test", quantity: "1", unitPrice: "20", taxRate: "0" }],
      },
      orgId,
    ),
  ])
  for (const result of attempts)
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/permission|business/i),
    })
})

it("uses the original writers: creates records, saves a draft and queues a matching claim for approval", async () => {
  const user = await newOrgOwner("Cafe")
  const orgId = user.orgId,
    ctx = { orgId, user }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, { modules })
  await createRule(ctx, {
    name: "Review travel",
    docType: "expense",
    steps: [{ approverType: "user", approverUserId: user.id }],
  })
  user.client.asCurrentRequest()
  expect((await saveProductAction(null, product, orgId)).ok).toBe(true)
  staff.client.asCurrentRequest()
  expect(await loadQuickForm(orgId, "invoice")).toMatchObject({
    kind: "invoice",
    props: { customers: [] },
  })
  const customer = await createCustomerAction(
    { name: "Acme", kind: "company", status: "active" },
    orgId,
  )
  if (!customer.ok || !customer.id) throw Error("Customer was not created")
  const form = await loadQuickForm(orgId, "invoice")
  if (form.kind !== "invoice") throw Error("No invoice")
  expect(form.props.customers.map((c) => c.id)).toContain(customer.id)
  const draft = await saveDraftAction(
    null,
    "invoice",
    {
      ...form.props.initial,
      currency: "USD",
      customerId: customer.id,
      lines: [{ description: "Coffee", quantity: "1", unitPrice: "20", taxRate: "0" }],
    },
    orgId,
  )
  expect(draft.ok).toBe(true)
  expect(
    await db
      .select({ status: invoice.status, number: invoice.number })
      .from(invoice)
      .where(eq(invoice.orgId, orgId)),
  ).toEqual([{ status: "draft", number: null }])
  const todo = await loadQuickForm(orgId, "task")
  if (todo.kind !== "task") throw Error("No task")
  expect((await createTaskAction({ ...todo.props, title: "Count cups" }, orgId)).ok).toBe(true)
  expect((await db.select().from(task).where(eq(task.orgId, orgId)))[0]?.assigneeId).toBe(staff.id)
  expect(await submitExpenseAction(claim, orgId)).toMatchObject({ ok: true, status: "submitted" })
  expect((await db.select().from(expense).where(eq(expense.orgId, orgId)))[0]?.submittedBy).toBe(
    staff.id,
  )
})

it("loads only editable records in the active business and rechecks the business on save", async () => {
  const owner = await newOrgOwner("Record drawers")
  const { orgId } = owner
  const ctx = { orgId, user: owner }
  const staff = await addMember(owner, "member")
  await setFeatures(ctx, { modules })
  owner.client.asCurrentRequest()
  const customer = { kind: "company", status: "lead", name: "Acme", tags: "Coffee, Local" } as const
  const c = await createCustomerAction(customer, orgId)
  const p = await saveProductAction(null, product, orgId)
  if (!c.ok || !c.id || !p.ok || !p.id) throw new Error("Missing fixture")
  const denied = { kind: "denied" }
  expect(await loadRecordEditor(orgId, "customer", c.id)).toMatchObject({
    kind: "customer",
    props: { id: c.id, initial: { name: "Acme", tags: "coffee, local" } },
  })
  expect(await loadRecordEditor(orgId, "product", p.id)).toMatchObject({
    kind: "product",
    props: { id: p.id, initial: { sku: product.sku, price: "4.00", preferredSupplierId: "" } },
  })
  expect(await loadRecordEditor(orgId, "customer", "invalid")).toEqual(denied)
  expect(await loadRecordEditor(orgId, "other", p.id)).toEqual(denied)
  const other = await newOrgOwner("Other business")
  await setFeatures({ orgId: other.orgId, user: other }, { modules })
  other.client.asCurrentRequest()
  expect(await loadRecordEditor(other.orgId, "product", p.id)).toEqual(denied)
  expect(await loadRecordEditor(other.orgId, "customer", c.id)).toEqual(denied)
  staff.client.asCurrentRequest()
  expect(await loadRecordEditor(orgId, "product", p.id)).toEqual(denied)
  owner.client.asCurrentRequest()
  expect(await loadRecordEditor(other.orgId, "customer", c.id)).toEqual(denied)
  expect(
    (await updateCustomerAction(c.id, { ...customer, name: "Wrong business" }, other.orgId)).ok,
  ).toBe(false)
  expect(await updateCustomerAction(c.id, { ...customer, name: "New name" }, orgId)).toEqual({
    ok: true,
    id: c.id,
  })
  expect(await loadRecordEditor(orgId, "customer", c.id)).toMatchObject({
    props: { initial: { name: "New name" } },
  })
  await setFeatures(ctx, { modules: planModules(["inventory"]).modules })
  expect(await loadRecordEditor(orgId, "customer", c.id)).toEqual(denied)
  expect((await updateCustomerAction(c.id, customer, orgId)).ok).toBe(false)
})
