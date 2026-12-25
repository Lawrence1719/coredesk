import "@/lib/retail"
/**
 * Jobs: custom work from a quote or from scratch, stages, customer sign-off,
 * materials and labour against the job, estimate vs actual, and billing at a
 * fixed price (with a deposit) or cost plus markup.
 */
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import {
  invoice,
  invoiceLine,
  job,
  jobCost,
  jobStageLog,
  stockLevel,
  stockMovement,
  task,
} from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import { createDraft, sendInvoice } from "@templates/invoicing"
import {
  addOtherCost,
  advanceStage,
  cancelJob,
  completeJob,
  createJob,
  getJob,
  invoiceJob,
  jobFromQuote,
  logLabour,
  removeCost,
  signOff,
  startJob,
  updateJob,
  useMaterial,
} from "@templates/jobs"
import { asc, eq, sql } from "drizzle-orm"
import { describe, expect, it, vi } from "vitest"

import { removeCostAction, useMaterialAction } from "@/app/actions/jobs"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

// after() requires a Next HTTP response; keep the real event subscribers and guards.
vi.mock("@/lib/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/events")>()),
  flushEventsLater: vi.fn(),
}))

type Person = { id: string; name: string; email: string }
const ctxOf = (orgId: string, u: Person) => ({
  orgId,
  user: { id: u.id, name: u.name, email: u.email },
})
const today = () => new Date().toISOString().slice(0, 10)

async function setup() {
  const org = await newOrgOwner("Fabricator")
  const ctx = ctxOf(org.orgId, org)
  const [shop, steel, mae] = await Promise.all([
    createLocation(ctx, { name: "Shop" }),
    createProduct(ctx, {
      sku: "STEEL",
      name: "Steel tube",
      unit: "m",
      currency: "USD",
      cost: "8",
      price: "0",
      reorderPoint: "40",
    }),
    createCustomer(ctx, { kind: "person", name: "Mae Santos", status: "active" }),
  ])
  await receiveStock(ctx, steel.id, { locationId: shop.id, quantity: "50", unitCost: "8" })
  return { org, ctx, shop, steel, mae }
}
type S = Awaited<ReturnType<typeof setup>>

const gate = (s: S, extra: Record<string, unknown> = {}) =>
  createJob(s.ctx, {
    customerId: s.mae.id,
    title: "Steel driveway gate",
    specs: "3 m wide, powder-coated black",
    pricing: "fixed",
    quotedPrice: "1200",
    currency: "USD",
    estMaterials: "200",
    estLabourHours: "16",
    labourRate: "20",
    locationId: s.shop.id,
    ...extra,
  })

async function onHand(productId: string) {
  const [r] = await db
    .select({
      q: sql<number>`coalesce(sum(${stockLevel.quantityMilli}), 0)::bigint`.mapWith(Number),
    })
    .from(stockLevel)
    .where(eq(stockLevel.productId, productId))
  return r?.q ?? 0
}

async function finishStages(s: S, id: string) {
  const j = (await getJob(s.org.orgId, id))!
  for (let i = j.stagesDone; i < j.stages.length; i++) await advanceStage(s.ctx, id)
}

describe("jobs", () => {
  it("tracks materials and labour against the estimate and bills the fixed price less the deposit", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { jobs: { stages: ["Cut", "Weld", "Install"] } })
    const j = await gate(s, { depositPercent: "30" })
    expect(j.stages).toEqual(["Cut", "Weld", "Install"])
    await expect(
      logLabour(s.ctx, j.id, { description: "Cutting", minutes: "60", incurredOn: today() }),
    ).rejects.toMatchObject({
      status: 409,
    })
    await startJob(s.ctx, j.id)
    let view = (await getJob(s.org.orgId, j.id))!
    expect(view.depositInvoice?.totalCents).toBe(36_000)

    // 12 m of steel at 8.00, 10 hours at 20.00, 45.00 of powder coating.
    await useMaterial(s.ctx, j.id, { productId: s.steel.id, quantity: "12", incurredOn: today() })
    expect(await onHand(s.steel.id)).toBe(38_000)
    await logLabour(s.ctx, j.id, {
      description: "Cutting and welding",
      minutes: "600",
      incurredOn: today(),
    })
    await addOtherCost(s.ctx, j.id, {
      description: "Powder coating",
      amount: "45",
      incurredOn: today(),
    })
    view = (await getJob(s.org.orgId, j.id))!
    expect(view.costing.actual).toEqual({
      materials: 9600,
      labour: 20_000,
      other: 4500,
      total: 34_100,
    })
    expect(view.costing.estimate.total).toBe(20_000 + 32_000)
    expect(view.costing.margin).toBe(120_000 - 34_100)

    // A material logged by mistake goes back into stock.
    const extra = await useMaterial(s.ctx, j.id, {
      productId: s.steel.id,
      quantity: "5",
      incurredOn: today(),
    })
    await removeCost(s.ctx, extra!.id, { canReturnStock: true })
    expect(await onHand(s.steel.id)).toBe(38_000)
    expect((await getJob(s.org.orgId, j.id))?.materialCostCents).toBe(9600)

    // Every stage first.
    await expect(completeJob(s.ctx, j.id)).rejects.toMatchObject({ status: 409 })
    await finishStages(s, j.id)
    await expect(advanceStage(s.ctx, j.id)).rejects.toMatchObject({ status: 409 })
    const stages = await db
      .select()
      .from(jobStageLog)
      .where(eq(jobStageLog.jobId, j.id))
      .orderBy(asc(jobStageLog.stageIndex))
    expect(stages.map((x) => x.stage)).toEqual(["Cut", "Weld", "Install"])
    await completeJob(s.ctx, j.id)

    const inv = await invoiceJob(s.ctx, j.id)
    const lines = await db
      .select()
      .from(invoiceLine)
      .where(eq(invoiceLine.invoiceId, inv.id))
      .orderBy(asc(invoiceLine.position))
    expect(lines.map((l) => l.amountCents)).toEqual([120_000, -36_000])
    await expect(invoiceJob(s.ctx, j.id)).rejects.toMatchObject({ status: 409 })
    // Finished jobs and their costs are final.
    await expect(
      logLabour(s.ctx, j.id, { description: "x", minutes: "5", incurredOn: today() }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(db.update(job).set({ title: "x" }).where(eq(job.id, j.id))).rejects.toThrow()
    await expect(db.delete(jobCost).where(eq(jobCost.jobId, j.id))).rejects.toThrow()
  })

  it("bills cost plus markup when the business prices that way", async () => {
    const s = await setup()
    const j = await gate(s, { pricing: "cost_plus", markupPercent: "40", quotedPrice: "" })
    await startJob(s.ctx, j.id)
    await logLabour(s.ctx, j.id, {
      description: "Repair",
      minutes: "120",
      incurredOn: today(),
      rate: "30",
    })
    await addOtherCost(s.ctx, j.id, { description: "Parts", amount: "40", incurredOn: today() })
    await finishStages(s, j.id)
    await completeJob(s.ctx, j.id)
    const inv = await invoiceJob(s.ctx, j.id)
    // (60.00 + 40.00) × 1.4 = 140.00
    expect(inv.totalCents).toBe(14_000)
  })

  it("waits for the customer's sign-off when required", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { jobs: { requireSignOff: true, stages: ["Build"] } })
    const j = await gate(s)
    await startJob(s.ctx, j.id)
    await expect(signOff(s.ctx, j.id, { name: "Mae Santos" })).rejects.toMatchObject({
      status: 409,
    })
    await advanceStage(s.ctx, j.id, "Installed on site")
    expect((await getJob(s.org.orgId, j.id))?.status).toBe("awaiting_signoff")
    await expect(completeJob(s.ctx, j.id)).rejects.toMatchObject({
      message: expect.stringContaining("sign off"),
    })
    await signOff(s.ctx, j.id, { name: "Mae Santos", note: "Looks great" })
    await completeJob(s.ctx, j.id)
    const view = (await getJob(s.org.orgId, j.id))!
    expect(view).toMatchObject({ status: "completed", signedOffBy: "Mae Santos" })
  })

  it("starts from a quote, once", async () => {
    const s = await setup()
    const q = await createDraft(s.ctx, "quote", {
      customerId: s.mae.id,
      issueDate: today(),
      dueOn: today(),
      currency: "USD",
      lines: [
        { description: "Custom balcony railing", quantity: "1", unitPrice: "850", taxRate: "0" },
      ],
    })
    await expect(jobFromQuote(s.ctx, q.id)).rejects.toMatchObject({ status: 409 })
    await sendInvoice(s.ctx, q.id)
    const j = await jobFromQuote(s.ctx, q.id)
    expect(j).toMatchObject({
      title: "Custom balcony railing",
      quotedPriceCents: 85_000,
      pricing: "fixed",
      quoteId: q.id,
    })
    await expect(jobFromQuote(s.ctx, q.id)).rejects.toMatchObject({ status: 409 })
    await cancelJob(s.ctx, j.id, "Customer changed their mind")
    await expect(jobFromQuote(s.ctx, q.id)).resolves.toBeTruthy()
  })

  it("refuses materials that aren't in stock, and keeps other organizations out", async () => {
    const s = await setup()
    const j = await gate(s)
    await startJob(s.ctx, j.id)
    await expect(
      useMaterial(s.ctx, j.id, { productId: s.steel.id, quantity: "500", incurredOn: today() }),
    ).rejects.toBeTruthy()
    expect(await onHand(s.steel.id)).toBe(50_000)
    const other = await newOrgOwner("Other")
    const octx = ctxOf(other.orgId, other)
    expect(await getJob(other.orgId, j.id)).toBeNull()
    await expect(
      logLabour(octx, j.id, { description: "x", minutes: "5", incurredOn: today() }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      createJob(octx, { customerId: s.mae.id, title: "x", pricing: "fixed", currency: "USD" }),
    ).rejects.toMatchObject({ status: 400 })
    void invoice
  })
})

it("does not start a deposit job without Invoicing and drafts one final bill under concurrent clicks", async () => {
  const s = await setup()
  const j = await gate(s, { depositPercent: "25" })
  await setFeatures(s.ctx, { modules: { invoicing: false } })
  await expect(startJob(s.ctx, j.id)).rejects.toThrow(/invoicing/i)
  expect(await db.select().from(job).where(eq(job.id, j.id))).toMatchObject([
    { status: "draft", depositInvoiceId: null },
  ])
  await setFeatures(s.ctx, { modules: { invoicing: true } })
  await startJob(s.ctx, j.id)
  await finishStages(s, j.id)
  await completeJob(s.ctx, j.id)
  const results = await Promise.allSettled([invoiceJob(s.ctx, j.id), invoiceJob(s.ctx, j.id)])
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  const bills = await db.select().from(invoice).where(eq(invoice.orgId, s.org.orgId))
  expect(bills.map((b) => b.totalCents).sort((a, b) => a - b)).toEqual([30000, 90000])
})

it("returns mistaken material once, reverses its cost and closes the reorder task", async () => {
  const s = await setup()
  const j = await gate(s)
  await startJob(s.ctx, j.id)
  const c = await useMaterial(s.ctx, j.id, {
    productId: s.steel.id,
    quantity: "12",
    incurredOn: today(),
  })
  const reorders = () => db.select().from(task).where(eq(task.sourceId, s.steel.id))
  expect(await reorders()).toHaveLength(1)
  // A second cost leaves enough balance that a duplicate reversal could otherwise succeed.
  const second = await useMaterial(s.ctx, j.id, {
    productId: s.steel.id,
    quantity: "12",
    incurredOn: today(),
  })
  const results = await Promise.allSettled([
    removeCost(s.ctx, c!.id, { canReturnStock: true }),
    removeCost(s.ctx, c!.id, { canReturnStock: true }),
  ])
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect(await onHand(s.steel.id)).toBe(38000)
  expect((await getJob(s.org.orgId, j.id))?.materialCostCents).toBe(9600)
  await removeCost(s.ctx, second!.id, { canReturnStock: true })
  expect(await onHand(s.steel.id)).toBe(50000)
  expect((await getJob(s.org.orgId, j.id))?.materialCostCents).toBe(0)
  expect(await reorders()).toMatchObject([{ status: "done" }])
})

it("never treats material cost as an amount in another job currency", async () => {
  const s = await setup()
  const j = await gate(s, { currency: "EUR" })
  await startJob(s.ctx, j.id)
  await expect(
    useMaterial(s.ctx, j.id, { productId: s.steel.id, quantity: "1", incurredOn: today() }),
  ).rejects.toThrow(/currency/i)
  expect(await onHand(s.steel.id)).toBe(50000)
})

it("preserves the source location and currency while a job holds issued stock", async () => {
  const s = await setup()
  const j = await gate(s)
  await startJob(s.ctx, j.id)
  const cost = await useMaterial(s.ctx, j.id, {
    productId: s.steel.id,
    quantity: "1",
    incurredOn: today(),
  })
  const input = {
    customerId: s.mae.id,
    title: "New title",
    pricing: "fixed" as const,
    currency: "USD" as const,
  }
  await expect(updateJob(s.ctx, j.id, input)).rejects.toMatchObject({
    fieldErrors: { locationId: expect.any(String) },
  })
  await expect(
    updateJob(s.ctx, j.id, { ...input, currency: "EUR", locationId: s.shop.id }),
  ).rejects.toMatchObject({ fieldErrors: { currency: expect.any(String) } })
  await removeCost(s.ctx, cost!.id, { canReturnStock: true })
  await updateJob(s.ctx, j.id, input)
  expect(await onHand(s.steel.id)).toBe(50000)
})

it("posts one job material issue per submission and never replays a reversed issue", async () => {
  const s = await setup()
  const j = await gate(s)
  await startJob(s.ctx, j.id)
  const input = {
    productId: s.steel.id,
    quantity: "3",
    incurredOn: today(),
    requestId: crypto.randomUUID(),
  }
  const [a, b] = await Promise.all([
    useMaterial(s.ctx, j.id, input),
    useMaterial(s.ctx, j.id, input),
  ])
  expect(a?.id).toBe(b?.id)
  expect(await onHand(s.steel.id)).toBe(47000)
  expect((await getJob(s.org.orgId, j.id))?.materialCostCents).toBe(2400)
  const movements = await db
    .select()
    .from(stockMovement)
    .where(eq(stockMovement.orgId, s.org.orgId))
  expect(movements.filter((m) => m.kind === "issue")).toMatchObject([
    { unitCostCents: 800, quantityMilli: -3000 },
  ])
  await expect(useMaterial(s.ctx, j.id, { ...input, quantity: "4" })).rejects.toThrow(/different/i)
  await expect(removeCost(s.ctx, a!.id, { canReturnStock: false })).rejects.toThrow(/permission/)
  expect(await onHand(s.steel.id)).toBe(47000)
  await removeCost(s.ctx, a!.id, { canReturnStock: true })
  await expect(useMaterial(s.ctx, j.id, input)).rejects.toThrow(/reversed/i)
  expect(await onHand(s.steel.id)).toBe(50000)
})

it("shows stock shortages and blocks material issues and returns if Inventory is disabled", async () => {
  const s = await setup()
  const j = await gate(s)
  await startJob(s.ctx, j.id)
  s.org.client.asCurrentRequest()
  const input = { productId: s.steel.id, quantity: "51", incurredOn: today() }
  const result = await useMaterialAction(j.id, input)
  expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Only .*Steel/i) })
  expect(result).not.toHaveProperty("fieldErrors")
  const cost = await useMaterial(s.ctx, j.id, { ...input, quantity: "1" })
  await setFeatures(s.ctx, { modules: { inventory: false } })
  expect(await useMaterialAction(j.id, { ...input, quantity: "1" })).toMatchObject({ ok: false })
  expect(await removeCostAction(cost!.id)).toMatchObject({ ok: false })
  expect(await onHand(s.steel.id)).toBe(49000)
  await setFeatures(s.ctx, { modules: { inventory: true } })
  expect(await removeCostAction(cost!.id)).toMatchObject({ ok: true })
  expect(await onHand(s.steel.id)).toBe(50000)
})

it("checks the actual stock location even when staff can move stock elsewhere", async () => {
  const s = await setup()
  const other = await createLocation(s.ctx, { name: "Other site" })
  const staff = await addMember(s.org, "member")
  const grant = (target: string, revision: number) =>
    changeAccess(s.ctx, {
      type: "profile",
      id: staff.memberId,
      revision,
      grants: [{ kind: "location", target, rights: JOBS["Stock clerk"]! }],
    })
  await grant(other.id, 0)
  staff.client.asCurrentRequest()

  const j = await gate(s)
  await startJob(s.ctx, j.id)
  const input = { productId: s.steel.id, quantity: "1", incurredOn: today() }
  const use = () => useMaterialAction(j.id, input)
  expect(await use()).toMatchObject({ ok: false, error: expect.stringMatching(/location/i) })
  const cost = await useMaterial(s.ctx, j.id, input)
  await expect(
    removeCost(ctxOf(s.org.orgId, staff), cost!.id, { canReturnStock: true }),
  ).rejects.toThrow(/location/i)
  expect(await onHand(s.steel.id)).toBe(49000)
  await grant(s.shop.id, 1)
  expect(await use()).toMatchObject({ ok: true })
  expect(await onHand(s.steel.id)).toBe(48000)
})
