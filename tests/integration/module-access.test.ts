import { randomUUID } from "node:crypto"
import { createRule, decide } from "@templates/approvals"
import { listCatalogItems } from "@templates/catalog"
import { db } from "@templates/db"
import { posShift, stockMovement } from "@templates/db/schema"
import { getFeatures, setFeatures } from "@templates/features"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import { checkout, getSale, openShift, saveRegister } from "@templates/pos"
import { eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { GET as exportMovements } from "@/app/(app)/inventory/movements/export/route"
import { completeReviewAction } from "@/app/actions/approvals"
import { countAction, receiveAction } from "@/app/actions/inventory"
import {
  createCatalogItemAction,
  openShiftAction,
  refundAction,
  startTrackingAction,
} from "@/app/actions/pos"
import { deskAccess } from "@/lib/desk-access"
import { addMember, newOrgOwner } from "../setup/client"

// Next's after() needs an HTTP response; exercise the real auth, settings and writers.
vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))

it("keeps sidebar destinations unique and scoped to enabled modules and role permissions", async () => {
  const owner = await newOrgOwner("Desk")
  const restricted = [
    "/payables/bills",
    "/payables/payments",
    "/payables/credits",
    "/invoices/settings",
    "/bookings/setup",
    "/memberships/plans",
  ]
  const pages = [...restricted, "/memberships/desk"]
  const { allowed } = await deskAccess()
  expect(allowed).toEqual(expect.arrayContaining(pages))
  expect(new Set(allowed).size).toBe(allowed.length)

  const staff = await addMember(owner, "member")
  staff.client.asCurrentRequest()
  const memberPages = (await deskAccess()).allowed
  expect(memberPages).toContain("/memberships/desk")
  for (const href of restricted) expect(memberPages).not.toContain(href)

  owner.client.asCurrentRequest()
  await setFeatures(
    { orgId: owner.orgId, user: owner },
    { modules: { payables: false, invoicing: false, bookings: false, memberships: false } },
  )
  const reduced = (await deskAccess()).allowed
  for (const href of pages) expect(reduced).not.toContain(href)
})

async function shop() {
  const owner = await newOrgOwner("Shop")
  const ctx = { orgId: owner.orgId, user: owner }
  const item = await createProduct(ctx, {
    sku: "LAT",
    name: "Latte",
    unit: "pcs",
    currency: "USD",
    price: "4.50",
  })
  const location = await createLocation(ctx, { name: "Shop" })
  const input = { locationId: location.id, quantity: "2" }
  const till = await saveRegister(ctx, null, { name: "Counter", locationId: location.id })
  owner.client.asCurrentRequest()
  return { owner, ctx, item, input, till }
}

it("rejects stale receipts and CSV links, then restores access only in an enabled organization", async () => {
  const { ctx, owner, item, input } = await shop()
  const csv = () => exportMovements(new Request("http://localhost/inventory/movements/export"))
  expect((await receiveAction(item.id, input)).ok).toBe(true)
  expect(await (await csv()).text()).toContain("LAT")
  await setFeatures(ctx, { modules: { inventory: false } })
  expect(await receiveAction(item.id, input)).toMatchObject({ ok: false })
  expect((await csv()).status).toBe(403)
  expect(
    await db.select().from(stockMovement).where(eq(stockMovement.productId, item.id)),
  ).toHaveLength(1)

  const second = await owner.client.call("/organization/create", {
    name: "Second",
    slug: "second-" + owner.id,
  })
  expect(second.status).toBe(200)
  await owner.client.call("/organization/set-active", { organizationId: second.data.id })
  owner.client.asCurrentRequest()
  expect((await csv()).status).toBe(200)
  expect(await (await csv()).text()).not.toContain("LAT")
  await owner.client.call("/organization/set-active", { organizationId: ctx.orgId })
  owner.client.asCurrentRequest()
  expect((await csv()).status).toBe(403)
})

it("refuses a stock write inside the database even if a caller skipped the page and action", async () => {
  const { ctx, item, input } = await shop()
  await setFeatures(ctx, { modules: { inventory: false } })
  await expect(receiveStock(ctx, item.id, input)).rejects.toMatchObject({
    cause: { code: "23514", message: "Module disabled: inventory" },
  })
})

it("checks activation in addition to permission and prevents switching off a live till", async () => {
  const { owner, ctx, till } = await shop()
  const open = () => openShiftAction(till.id, { openingFloat: "0" })
  const viewer = await addMember(owner, "viewer")
  viewer.client.asCurrentRequest()
  expect((await open()).ok).toBe(false)
  owner.client.asCurrentRequest()
  await setFeatures(ctx, { modules: { pos: false } })
  expect((await open()).ok).toBe(false)
  expect(await db.select().from(posShift).where(eq(posShift.registerId, till.id))).toHaveLength(0)
  await setFeatures(ctx, { modules: { pos: true } })
  expect((await open()).ok).toBe(true)
  await expect(setFeatures(ctx, { modules: { pos: false } })).rejects.toMatchObject({ status: 409 })
})

it("cannot leave an open shift behind a disabled POS switch when the two writes race", async () => {
  const { ctx, till } = await shop()
  const outcomes = await Promise.allSettled([
    db.insert(posShift).values({
      orgId: ctx.orgId,
      registerId: till.id,
      openedBy: ctx.user.id,
      openingFloatCents: 0,
    }),
    setFeatures(ctx, { modules: { pos: false } }),
  ])
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1)
  const shifts = await db.select().from(posShift).where(eq(posShift.registerId, till.id))
  expect(shifts).toHaveLength((await getFeatures(ctx.orgId)).modules.pos ? 1 : 0)
})

it("limits non-stock catalog creation to an active POS manager and uses the business currency", async () => {
  const { owner, ctx } = await shop()
  const viewer = await addMember(owner, "viewer")
  const save = () =>
    createCatalogItemAction({
      kind: "service",
      name: "Fitting",
      unit: "hour",
      sku: "FIT",
      price: "25",
    })
  viewer.client.asCurrentRequest()
  expect((await save()).ok).toBe(false)
  owner.client.asCurrentRequest()
  await setFeatures(ctx, { modules: { pos: false } })
  expect((await save()).ok).toBe(false)
  await setFeatures(ctx, { modules: { pos: true, inventory: false } })
  expect((await save()).ok).toBe(true)
  expect((await save()).ok).toBe(false)
  expect(await listCatalogItems(ctx, "USD")).toMatchObject([{ sku: "FIT", priceCents: 2500 }])
})

it("allows only the original requester to complete a reviewed count through the server action", async () => {
  const { owner, ctx, item, input } = await shop()
  const admin = await addMember(owner, "admin")
  await createRule(ctx, {
    docType: "stock_variance",
    name: "Review",
    steps: [{ approverType: "role", approverRole: "admin" }],
  })
  owner.client.asCurrentRequest()
  const result = await countAction(item.id, { locationId: input.locationId, counted: "1.275" })
  if (!result.ok || !result.pendingReview) throw new Error("Expected a request")
  const id = result.pendingReview
  await decide({ orgId: ctx.orgId, user: admin }, id, { approved: true })
  admin.client.asCurrentRequest()
  expect((await completeReviewAction(id)).ok).toBe(false)
  owner.client.asCurrentRequest()
  expect(await completeReviewAction(id)).toEqual({ ok: true })
  expect((await completeReviewAction(id)).ok).toBe(false)
  expect(
    await db.select().from(stockMovement).where(eq(stockMovement.productId, item.id)),
  ).toMatchObject([{ id, quantityMilli: 1275 }])
})

it("guards cutover and completes a reviewed POS refund using only the stored request", async () => {
  const { owner, ctx, till, input } = await shop()
  const viewer = await addMember(owner, "viewer")
  const admin = await addMember(owner, "admin")
  owner.client.asCurrentRequest()
  await createCatalogItemAction({
    name: "Cake",
    sku: "CAKE",
    kind: "good",
    unit: "slice",
    price: "5",
  })
  const cake = (await listCatalogItems(ctx, "USD"))[0]!
  const data = { itemId: cake.id, locationId: input.locationId, counted: "10", cost: "1.50" }
  viewer.client.asCurrentRequest()
  expect((await startTrackingAction(data)).ok).toBe(false)
  owner.client.asCurrentRequest()
  expect((await startTrackingAction(data)).ok).toBe(true)
  await openShift(ctx, till.id, { openingFloat: "0" })
  const { sale } = await checkout(ctx, {
    registerId: till.id,
    clientKey: randomUUID(),
    lines: [{ productId: cake.id, quantity: "2" }],
    payments: [{ tender: "cash", amount: "10" }],
  })
  const { lines } = await getSale(ctx, sale.id)
  await createRule(ctx, {
    docType: "pos_refund",
    name: "Review return",
    steps: [{ approverType: "user", approverUserId: admin.id }],
  })
  const result = await refundAction(sale.id, {
    registerId: till.id,
    tender: "cash",
    reason: "Returned",
    restock: true,
    lines: [{ lineId: lines[0]!.id, quantity: "1" }],
  })
  if (!result.ok || !result.pendingReview) throw new Error("Expected a review")
  const id = result.pendingReview
  await decide({ orgId: ctx.orgId, user: admin }, id, { approved: true })
  expect((await completeReviewAction(id)).ok).toBe(true)
  expect((await getSale(ctx, sale.id)).lines[0]?.refundedCents).toBe(500)
})
