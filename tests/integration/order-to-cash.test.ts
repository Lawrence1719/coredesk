import { randomUUID } from "node:crypto"
import { planModules } from "@templates/core/modules"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { invoice, moneyEntry } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, getProduct, receiveStock } from "@templates/inventory"
import {
  deleteDraft,
  deletePayment,
  getInvoice,
  recordPayment,
  sendInvoice,
  today,
  updateDraft,
  voidInvoice,
} from "@templates/invoicing"
import {
  cancelOrder,
  confirmOrder,
  createOrder,
  fulfillOrder,
  getOrder,
  invoiceOrder,
  orderOptions,
  shippingReadiness,
  updateOrder,
} from "@templates/orders"
import { eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { recordPaymentAction, sendInvoiceAction } from "@/app/actions/invoicing"
import { fulfillOrderAction, invoiceOrderAction } from "@/app/actions/orders"
import { accessSettings, changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", async (original) => ({
  ...(await original<typeof import("@/lib/events")>()),
  flushEventsLater: vi.fn(),
}))

async function setup() {
  const user = await newOrgOwner("Roasters"),
    orgId = user.orgId,
    ctx = { orgId, user }
  user.client.asCurrentRequest()
  await setFeatures(ctx, {
    modules: planModules(["crm", "orders", "inventory", "invoicing"]).modules,
  })
  const customer = await createCustomer(ctx, {
    kind: "company",
    name: "Cedar Cafe",
    status: "active",
  })
  const loc = await createLocation(ctx, { name: "Warehouse" })
  const item = await createProduct(ctx, {
    sku: "BEAN",
    name: "Roast",
    unit: "kg",
    currency: "USD",
    price: "20",
    cost: "10",
  })
  await receiveStock(ctx, item.id, { locationId: loc.id, quantity: "5" })
  const lines = [
    { productId: item.id, description: "Roast", quantity: "2", unitPrice: "20", taxRate: "10" },
    { description: "Delivery", quantity: "1", unitPrice: "6" },
  ]
  const input = {
    customerId: customer.id,
    locationId: loc.id,
    orderDate: today(),
    currency: "USD" as const,
    lines,
  }
  const order = await createOrder(ctx, input)
  await confirmOrder(ctx, order.id)
  const draft = () => invoiceOrder(ctx, order.id)
  const sent = async () => (await sendInvoice(ctx, (await draft()).id)).invoice
  const stock = async () => (await getProduct(ctx, item.id)).onHandMilli
  const ledger = async () =>
    (await db.select().from(moneyEntry).where(eq(moneyEntry.orgId, orgId))).map(
      (m) => m.amountCents,
    )
  return { ctx, orgId, order, loc, input, draft, sent, stock, ledger }
}
const pay = (amount: string) => ({
  amount,
  paidOn: today(),
  method: "bank_transfer" as const,
  reference: "TR-7",
  paymentId: randomUUID(),
})

it("ships a taxed sale once, enforces sending and collection roles, and reconciles two payments", async () => {
  const { ctx, order, stock, orgId, ledger } = await setup()
  const member = await addMember(ctx.user, "member")
  member.client.asCurrentRequest()
  expect((await fulfillOrderAction(order.id, null)).ok).toBe(true)
  expect((await fulfillOrderAction(order.id, null)).ok).toBe(false)
  expect(await stock()).toBe(3000)
  const made = await invoiceOrderAction(order.id)
  if (!made.ok || !made.id) throw Error("Missing invoice")
  const id = made.id
  expect((await sendInvoiceAction(id, false)).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await recordPaymentAction(id, pay("10"))).ok).toBe(false)
  expect((await sendInvoiceAction(id, false)).ok).toBe(true)
  member.client.asCurrentRequest()
  expect((await recordPaymentAction(id, pay("10"))).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await recordPaymentAction(id, pay("10"))).ok).toBe(true)
  await recordPayment(ctx, id, pay("40"))
  expect((await getOrder(ctx, order.id)).invoice).toMatchObject({
    amountPaidCents: 5000,
    totalCents: 5000,
  })
  expect((await getInvoice({ orgId }, id)).sourceOrder?.id).toBe(order.id)
  expect((await ledger()).sort()).toEqual([1000, 4000])
})

it("makes only one draft even when two people invoice together", async () => {
  const { draft, orgId } = await setup()
  const results = await Promise.allSettled([draft(), draft()])
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect(await db.select().from(invoice).where(eq(invoice.orgId, orgId))).toHaveLength(1)
})

it("keeps linked amounts aligned and removes the link when discarding a draft", async () => {
  const { ctx, order, input, draft } = await setup()
  const inv = await draft()
  await expect(
    updateOrder(ctx, order.id, { ...input, lines: input.lines.slice(1) }),
  ).rejects.toMatchObject({ status: 409 })
  await expect(cancelOrder(ctx, order.id, "Withdrawn")).rejects.toMatchObject({ status: 409 })
  await expect(
    updateDraft(ctx, inv.id, { ...input, issueDate: today(), lines: input.lines.slice(1) }),
  ).rejects.toMatchObject({ status: 409 })
  await deleteDraft(ctx, inv.id)
  expect((await getOrder(ctx, order.id)).invoice).toBeNull()
  await updateOrder(ctx, order.id, { ...input, lines: input.lines.slice(1) })
  expect((await draft()).totalCents).toBe(600)
})

it("allows replacing a void invoice without erasing the original", async () => {
  const { ctx, sent, draft } = await setup()
  const old = await sent()
  await voidInvoice(ctx, old.id)
  expect((await draft()).id).not.toBe(old.id)
  expect((await getInvoice(ctx, old.id)).invoice.status).toBe("void")
})

it("checks enabled modules at both handoffs", async () => {
  const { ctx, order, stock } = await setup()
  await setFeatures(ctx, { modules: { inventory: false, invoicing: false } })
  expect(await shippingReadiness(ctx, order.id)).toEqual({})
  expect((await getOrder(ctx, order.id)).lines[0]?.available).toBeNull()
  expect((await invoiceOrderAction(order.id)).ok).toBe(false)
  expect((await fulfillOrderAction(order.id, null)).ok).toBe(false)
  expect(await stock()).toBe(5000)
})

it("rejects an old order snapshot and an unassigned shipping location", async () => {
  const { ctx, orgId, order, input, stock } = await setup()
  const previous = (await getOrder(ctx, order.id)).order.updatedAt.toISOString()
  await updateOrder(ctx, order.id, {
    ...input,
    lines: input.lines.map((l) => ({ ...l, quantity: "1" })),
  })
  await expect(fulfillOrder(ctx, order.id, { expectedUpdatedAt: previous })).rejects.toMatchObject({
    status: 409,
  })
  const other = await createLocation(ctx, { name: "Other" })
  const user = await addMember(ctx.user, "member")
  const member = (await accessSettings(ctx)).people.find((m) => m.email === user.email)!
  await changeAccess(ctx, {
    type: "profile",
    id: member.id,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  expect(Object.keys(await shippingReadiness({ orgId, user }, order.id))).toEqual([other.id])
  const outsider = await newOrgOwner("Other business")
  const foreign = { orgId: outsider.orgId, user: outsider }
  await createLocation(foreign, { name: "Warehouse" })
  expect(await shippingReadiness(foreign, order.id)).toEqual({})
  expect((await orderOptions({ orgId, user })).locations.map((l) => l.id)).toEqual([other.id])
  await expect(createOrder({ orgId, user }, input)).rejects.toMatchObject({
    fieldErrors: { locationId: expect.any(String) },
  })
  expect((await getOrder({ orgId, user }, order.id)).lines[0]?.available).toBeNull()
  await expect(fulfillOrder({ orgId, user }, order.id)).rejects.toMatchObject({ status: 403 })
  expect(await stock()).toBe(5000)
})

it("lets a scoped dispatcher ship only from an assigned site with movement rights", async () => {
  const { ctx, order, loc, stock } = await setup()
  const user = await addMember(ctx.user, "member")
  const shipStep = async () =>
    (await loadWorkflow("orders", "mine")).flow?.steps.find((s) => s.id === "ship")
  const assign = async (job: string, revision: number) => {
    ctx.user.client.asCurrentRequest()
    await changeAccess(ctx, {
      type: "profile",
      id: user.memberId,
      revision,
      grants: [{ kind: "location", target: loc.id, rights: JOBS[job]! }],
    })
    user.client.asCurrentRequest()
  }
  await assign("Inventory controller", 0)
  expect(await shipStep()).toMatchObject({ href: null, highlight: false })
  expect(await shippingReadiness({ orgId: ctx.orgId, user }, order.id)).toEqual({})
  expect((await fulfillOrderAction(order.id, loc.id)).ok).toBe(false)
  await assign("Stock clerk", 1)
  expect(await shipStep()).toMatchObject({ href: "/orders", highlight: true })
  expect((await fulfillOrderAction(order.id, loc.id)).ok).toBe(true)
  expect(await stock()).toBe(3000)
})

it("does not double post concurrent retries, changed requests, or stale partial payments", async () => {
  const { ctx, sent, ledger } = await setup()
  const inv = await sent(),
    p = { ...pay("10"), expectedBalanceCents: 5000 }
  const results = await Promise.all([recordPayment(ctx, inv.id, p), recordPayment(ctx, inv.id, p)])
  expect(results[0].payment.id).toBe(results[1].payment.id)
  await expect(
    recordPayment(ctx, inv.id, { ...p, amount: "9", expectedBalanceCents: 4000 }),
  ).rejects.toMatchObject({ status: 409 })
  await expect(recordPayment(ctx, inv.id, { ...p, paymentId: randomUUID() })).rejects.toMatchObject(
    { status: 409 },
  )
  expect(await ledger()).toEqual([1000])
})

it("corrects the same payment only once and cannot replay it after removal", async () => {
  const { ctx, sent, ledger } = await setup()
  const inv = await sent(),
    p = pay("10")
  const { payment } = await recordPayment(ctx, inv.id, p)
  await recordPayment(ctx, inv.id, pay("15"))
  const attempts = await Promise.allSettled([
    deletePayment(ctx, payment.id),
    deletePayment(ctx, payment.id),
  ])
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  await expect(recordPayment(ctx, inv.id, p)).rejects.toMatchObject({ status: 409 })
  expect((await getInvoice(ctx, inv.id)).invoice.amountPaidCents).toBe(1500)
  expect((await ledger()).sort()).toEqual([-1000, 1000, 1500])
})

it("allows changing order invoice terms but rejects sending the stale draft", async () => {
  const { ctx, input, draft } = await setup()
  const inv = await draft()
  const edited = await updateDraft(ctx, inv.id, {
    ...input,
    issueDate: today(),
    terms: "Due on receipt",
  })
  await expect(
    sendInvoice(ctx, inv.id, { expectedUpdatedAt: inv.updatedAt.toISOString() }),
  ).rejects.toMatchObject({ status: 409 })
  const { invoice: sent } = await sendInvoice(ctx, inv.id, {
    expectedUpdatedAt: edited.updatedAt.toISOString(),
  })
  expect(sent).toMatchObject({ terms: "Due on receipt", totalCents: 5000 })
})

it("allows either payment or voiding, never both, when they race", async () => {
  const { ctx, sent, ledger } = await setup()
  const inv = await sent()
  const attempts = await Promise.allSettled([
    recordPayment(ctx, inv.id, pay("10")),
    voidInvoice(ctx, inv.id),
  ])
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  const { invoice: after } = await getInvoice(ctx, inv.id)
  expect(after.amountPaidCents).toBe(after.status === "void" ? 0 : 1000)
  expect(await ledger()).toEqual(after.status === "void" ? [] : [1000])
})
