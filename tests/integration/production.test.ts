/**
 * Production: recipes (versions, loops refused, cost rollup), work orders
 * (backflush or manual materials, costing levels, over-production), material
 * planning into purchase requests, and make-to-stock / make-to-order.
 */

import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import {
  product,
  purchaseRequisition,
  purchaseRequisitionLine,
  stockLevel,
  stockMovement,
  workOrder,
  workOrderCompletion,
} from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, issueStock, receiveStock } from "@templates/inventory"
import { confirmOrder, createOrder } from "@templates/orders"
import {
  cancelWorkOrder,
  closeWorkOrder,
  completeWorkOrder,
  createWorkOrder,
  getBom,
  getWorkOrder,
  issueMaterials,
  materialsPlan,
  planSubassemblies,
  releaseWorkOrder,
  requestShortages,
  saveBom,
  workOrderForLowStock,
  workOrdersForSalesOrder,
} from "@templates/production"
import { cancelRequest } from "@templates/purchasing"
import { and, eq, sql } from "drizzle-orm"
import { describe, expect, it, vi } from "vitest"
import { completeWorkOrderAction } from "@/app/actions/production"
import { flushEvents } from "@/lib/events"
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

/**
 * A bakery: bread (made) from flour 0.5 kg at 2.00/kg and yeast 0.01 kg at
 * 30.00/kg per loaf, in batches of 10 with 30 minutes at 12.00/hour.
 */
async function setup() {
  const org = await newOrgOwner("Bakery")
  const ctx = ctxOf(org.orgId, org)
  const [kitchen, flour, yeast, bread] = await Promise.all([
    createLocation(ctx, { name: "Kitchen" }),
    createProduct(ctx, {
      sku: "FLOUR",
      name: "Flour",
      unit: "kg",
      currency: "USD",
      cost: "2",
      price: "0",
    }),
    createProduct(ctx, {
      sku: "YEAST",
      name: "Yeast",
      unit: "kg",
      currency: "USD",
      cost: "30",
      price: "0",
    }),
    createProduct(ctx, {
      sku: "BREAD",
      name: "Bread",
      unit: "pcs",
      currency: "USD",
      cost: "0",
      price: "5",
    }),
  ])
  await saveBom(ctx, bread.id, {
    outputQty: "10",
    components: [
      { componentId: flour.id, quantity: "5" },
      { componentId: yeast.id, quantity: "0.1" },
    ],
    operations: [{ name: "Mix and bake", minutes: 30, labourRate: "12" }],
  })
  await receiveStock(ctx, flour.id, { locationId: kitchen.id, quantity: "100", unitCost: "2" })
  await receiveStock(ctx, yeast.id, { locationId: kitchen.id, quantity: "2", unitCost: "30" })
  return { org, ctx, kitchen, flour, yeast, bread }
}
type S = Awaited<ReturnType<typeof setup>>

async function onHand(productId: string) {
  const [r] = await db
    .select({
      q: sql<number>`coalesce(sum(${stockLevel.quantityMilli}), 0)::bigint`.mapWith(Number),
    })
    .from(stockLevel)
    .where(eq(stockLevel.productId, productId))
  return r?.q ?? 0
}

const wo = (s: S, qty: string) =>
  createWorkOrder(s.ctx, { productId: s.bread.id, quantity: qty, locationId: s.kitchen.id })

describe("recipes", () => {
  it("versions, refuses loops, and rolls up the cost by costing level", async () => {
    const s = await setup()
    const view = await getBom(s.org.orgId, s.bread.id)
    expect(view?.active?.version).toBe(1)
    // Per loaf: flour 0.5 × 2.00 + yeast 0.01 × 30.00 = 1.30; labour 6.00 / 10 = 0.60.
    expect(view?.cost?.materials).toBeCloseTo(130)
    expect(view?.cost?.labour).toBeCloseTo(60)
    expect(view?.cost?.total).toBeCloseTo(190)
    // The product is now made, not bought.
    const [b] = await db.select().from(product).where(eq(product.id, s.bread.id))
    expect(b?.replenishment).toBe("make_to_stock")

    await setFeatures(s.ctx, { production: { costing: "full", overheadPercent: 10 } })
    expect((await getBom(s.org.orgId, s.bread.id))?.cost?.total).toBeCloseTo(209)

    // Sandwich made from bread: bread can't then be made from sandwiches.
    const sandwich = await createProduct(s.ctx, {
      sku: "SAND",
      name: "Sandwich",
      unit: "pcs",
      currency: "USD",
      cost: "0",
      price: "8",
    })
    await saveBom(s.ctx, sandwich.id, {
      outputQty: "1",
      components: [{ componentId: s.bread.id, quantity: "1" }],
    })
    await expect(
      saveBom(s.ctx, s.bread.id, {
        outputQty: "10",
        components: [{ componentId: sandwich.id, quantity: "1" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      saveBom(s.ctx, s.bread.id, {
        outputQty: "10",
        components: [{ componentId: s.bread.id, quantity: "1" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    // Made components roll up from their own recipe.
    const sv = await getBom(s.org.orgId, sandwich.id)
    expect(sv?.cost?.materials).toBeCloseTo(209)

    // A new version; work orders keep the one they were made with.
    const w = await wo(s, "10")
    await saveBom(s.ctx, s.bread.id, {
      outputQty: "10",
      components: [{ componentId: s.flour.id, quantity: "6" }],
    })
    expect((await getBom(s.org.orgId, s.bread.id))?.versions.map((v) => v.version)).toEqual([2, 1])
    expect(
      (await getWorkOrder(s.org.orgId, w.id))?.materials.map((m) => m.requiredMilli).sort(),
    ).toEqual([100, 5000])
  })
})

describe("work orders", () => {
  it("backflushes materials and stocks output at its cost", async () => {
    const s = await setup()
    const w = await wo(s, "20")
    await expect(completeWorkOrder(s.ctx, w.id, { quantity: "5" })).rejects.toMatchObject({
      status: 409,
    })
    await releaseWorkOrder(s.ctx, w.id)
    const r1 = await completeWorkOrder(s.ctx, w.id, { quantity: "10" })
    // 10 loaves: 5 kg flour (10.00) + 0.1 kg yeast (3.00) + 30 min labour (6.00) = 19.00 → 1.90 each.
    expect(r1.completion).toMatchObject({
      materialCostCents: 1300,
      labourCostCents: 600,
      unitCostCents: 190,
    })
    expect(await onHand(s.bread.id)).toBe(10_000)
    expect(await onHand(s.flour.id)).toBe(95_000)
    const [b] = await db.select().from(product).where(eq(product.id, s.bread.id))
    expect(b?.costCents).toBe(190)
    expect((await getWorkOrder(s.org.orgId, w.id))?.status).toBe("in_progress")

    // No over-production by default.
    await expect(completeWorkOrder(s.ctx, w.id, { quantity: "11" })).rejects.toMatchObject({
      status: 400,
    })
    // Scrap costs more per good unit; actual labour overrides the recipe.
    const r2 = await completeWorkOrder(s.ctx, w.id, {
      quantity: "8",
      scrap: "2",
      labourMinutes: "45",
    })
    expect(r2.completion).toMatchObject({
      materialCostCents: 1300,
      labourCostCents: 900,
      unitCostCents: 275,
    })
    expect(r2.workOrder.status).toBe("in_progress")
    await closeWorkOrder(s.ctx, w.id)
    expect((await getWorkOrder(s.org.orgId, w.id))?.status).toBe("completed")
    // Output records are append-only.
    await expect(db.update(workOrderCompletion).set({ unitCostCents: 1 })).rejects.toThrow()
    await expect(
      db.update(workOrder).set({ notes: "x" }).where(eq(workOrder.id, w.id)),
    ).rejects.toThrow()
  })

  it("refuses output it can't make from stock, and changes nothing", async () => {
    const s = await setup()
    const w = await wo(s, "300") // needs 3 kg yeast, only 2 on hand
    await releaseWorkOrder(s.ctx, w.id)
    await expect(completeWorkOrder(s.ctx, w.id, { quantity: "300" })).rejects.toMatchObject({
      status: 400,
    })
    expect(await onHand(s.flour.id)).toBe(100_000)
    expect(await onHand(s.bread.id)).toBe(0)
    expect((await getWorkOrder(s.org.orgId, w.id))?.producedMilli).toBe(0)
  })

  it("requires manual coverage of every input, costs staged issues once and rejects stale forms", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { production: { consumption: "manual", costing: "materials" } })
    const w = await wo(s, "10")
    await releaseWorkOrder(s.ctx, w.id)
    const view = (await getWorkOrder(s.org.orgId, w.id))!
    const items = view.materials.map((m) => ({
      materialId: m.id,
      quantity: String(m.requiredMilli / 2000),
      expectedIssuedMilli: 0,
    }))
    await expect(completeWorkOrder(s.ctx, w.id, { quantity: "5" })).rejects.toThrow(/issue/i)
    await issueMaterials(s.ctx, w.id, { items: [items[0]!] })
    await expect(completeWorkOrder(s.ctx, w.id, { quantity: "5" })).rejects.toThrow(/issue/i)
    expect(await onHand(s.bread.id)).toBe(0)
    const attempts = await Promise.allSettled(
      [0, 1].map(() => issueMaterials(s.ctx, w.id, { items: [items[1]!] })),
    )
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1)
    const first = await completeWorkOrder(s.ctx, w.id, { quantity: "5" })
    expect(first.completion.materialCostCents).toBe(650)
    await expect(completeWorkOrder(s.ctx, w.id, { quantity: "1" })).rejects.toThrow(/issue/i)
    await setFeatures(s.ctx, { production: { consumption: "backflush" } })
    await expect(issueMaterials(s.ctx, w.id, { items })).rejects.toThrow(/automatic/i)
    const second = await completeWorkOrder(s.ctx, w.id, { quantity: "5" })
    expect(second.completion.materialCostCents).toBe(650)
    expect(await onHand(s.flour.id)).toBe(95000)
    expect(await onHand(s.yeast.id)).toBe(1900)
    expect(await onHand(s.bread.id)).toBe(10000)
  })

  it("credits pre-issued stock across a mode switch and charges scrap to replacement demand", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { production: { consumption: "manual", costing: "materials" } })
    const w = await wo(s, "10")
    await releaseWorkOrder(s.ctx, w.id)
    const view = (await getWorkOrder(s.org.orgId, w.id))!
    await issueMaterials(s.ctx, w.id, {
      items: view.materials.map((m) => ({
        materialId: m.id,
        quantity: String(m.requiredMilli / 1000),
      })),
    })
    await setFeatures(s.ctx, { production: { consumption: "backflush" } })
    const r = await completeWorkOrder(s.ctx, w.id, { quantity: "8", scrap: "2" })
    expect(r.completion.materialCostCents).toBe(1300)
    expect(await onHand(s.flour.id)).toBe(95000)
    expect(
      (await getWorkOrder(s.org.orgId, w.id))?.materials.find((m) => m.componentId === s.flour.id)
        ?.remainingMilli,
    ).toBe(1000)
    expect(
      (await materialsPlan(s.org.orgId)).find((m) => m.productId === s.flour.id)?.needMilli,
    ).toBe(1000)
    const last = await completeWorkOrder(s.ctx, w.id, { quantity: "2" })
    expect(last.completion.materialCostCents).toBe(260)
    expect(last.workOrder.absorbedMaterialCents).toBe(1560)
  })

  it("rounds cumulative backflush, not each report, and rejects a reused key on another order", async () => {
    const s = await setup()
    await saveBom(s.ctx, s.bread.id, {
      outputQty: "3",
      components: [{ componentId: s.flour.id, quantity: "1" }],
      operations: [],
    })
    const w = await wo(s, "3")
    const other = await wo(s, "3")
    await releaseWorkOrder(s.ctx, w.id)
    await releaseWorkOrder(s.ctx, other.id)
    const input = { quantity: "1", idempotencyKey: crypto.randomUUID() }
    await completeWorkOrder(s.ctx, w.id, input)
    await completeWorkOrder(s.ctx, w.id, { quantity: "1" })
    const last = await completeWorkOrder(s.ctx, w.id, { quantity: "1" })
    expect(await onHand(s.flour.id)).toBe(99000)
    expect(last.workOrder.materialCostCents).toBe(200)
    const moves = await db
      .select()
      .from(stockMovement)
      .where(and(eq(stockMovement.orgId, s.org.orgId), eq(stockMovement.kind, "issue")))
    expect(moves).toHaveLength(3)
    expect(moves.every((m) => m.unitCostCents === 200)).toBe(true)
    await expect(completeWorkOrder(s.ctx, other.id, input)).rejects.toThrow(/different/i)
    await expect(completeWorkOrder(s.ctx, w.id, { ...input, quantity: "2" })).rejects.toThrow(
      /different/i,
    )
  })

  it("refuses mixed-currency inputs and output changes without touching stock", async () => {
    const s = await setup()
    const w = await wo(s, "10")
    await releaseWorkOrder(s.ctx, w.id)
    for (const p of [s.flour, s.bread]) {
      await db.update(product).set({ currency: "EUR" }).where(eq(product.id, p.id))
      await expect(completeWorkOrder(s.ctx, w.id, { quantity: "10" })).rejects.toThrow(/currency/i)
      expect((await getBom(s.org.orgId, s.bread.id))?.cost).toBeNull()
      await db.update(product).set({ currency: "USD" }).where(eq(product.id, p.id))
    }
    expect(await onHand(s.flour.id)).toBe(100000)
    expect(await onHand(s.bread.id)).toBe(0)
  })

  it("issues materials by hand and spreads their cost over the output", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { production: { consumption: "manual", costing: "materials" } })
    const w = await wo(s, "10")
    await releaseWorkOrder(s.ctx, w.id)
    const view = (await getWorkOrder(s.org.orgId, w.id))!
    await issueMaterials(s.ctx, w.id, {
      items: view.materials.map((m) => ({
        materialId: m.id,
        quantity: String(m.requiredMilli / 1000),
      })),
    })
    expect(await onHand(s.flour.id)).toBe(95_000)
    const r1 = await completeWorkOrder(s.ctx, w.id, { quantity: "4" })
    expect(r1.completion).toMatchObject({
      materialCostCents: 520,
      labourCostCents: 0,
      unitCostCents: 130,
    })
    // Nothing more leaves stock on completion.
    expect(await onHand(s.flour.id)).toBe(95_000)
    const r2 = await completeWorkOrder(s.ctx, w.id, { quantity: "6" })
    expect(r2.completion.materialCostCents).toBe(780)
    expect(r2.workOrder.status).toBe("completed")
    await expect(cancelWorkOrder(s.ctx, w.id, "Oops")).rejects.toMatchObject({ status: 409 })
  })

  it("records one output for the same key, even sent at once, and can't over-produce under a race", async () => {
    const s = await setup()
    const w = await wo(s, "10")
    await releaseWorkOrder(s.ctx, w.id)
    const input = { quantity: "3", idempotencyKey: "batch-0001" }
    const [a, b] = await Promise.all([
      completeWorkOrder(s.ctx, w.id, input),
      completeWorkOrder(s.ctx, w.id, input),
    ])
    expect(a.completion.id).toBe(b.completion.id)
    expect(await onHand(s.bread.id)).toBe(3000)
    const results = await Promise.allSettled(
      [0, 1, 2, 3].map(() => completeWorkOrder(s.ctx, w.id, { quantity: "3" })),
    )
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2)
    expect(await onHand(s.bread.id)).toBe(9000)
  })
})

describe("planning", () => {
  it("nets open requests once across concurrent planners, then requests only added demand", async () => {
    const s = await setup()
    await wo(s, "300")
    const concurrent = await Promise.all([requestShortages(s.ctx), requestShortages(s.ctx)])
    expect(concurrent.filter(Boolean)).toHaveLength(1)
    const flour = async () =>
      (await materialsPlan(s.ctx.orgId)).find((p) => p.productId === s.flour.id)!
    expect(await flour()).toMatchObject({
      shortageMilli: 50000,
      requestedMilli: 50000,
      toRequestMilli: 0,
      onOrderMilli: 0,
    })
    expect(await requestShortages(s.ctx)).toBeNull()
    await wo(s, "20")
    expect(await flour()).toMatchObject({ toRequestMilli: 10000 })
    const extra = await requestShortages(s.ctx)
    expect(extra).toBeTruthy()
    expect(await flour()).toMatchObject({ requestedMilli: 60000, toRequestMilli: 0 })
    await cancelRequest(s.ctx, extra!.id, { canManage: true })
    expect(await flour()).toMatchObject({ requestedMilli: 50000, toRequestMilli: 10000 })
  })

  it("nets shared stock across releases without ordering unrelated draft demand", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { production: { requestShortagesOnRelease: true } })
    const first = await wo(s, "150")
    const second = await wo(s, "150")
    await wo(s, "100")
    expect((await releaseWorkOrder(s.ctx, first.id)).requestId).toBeNull()
    const next = await releaseWorkOrder(s.ctx, second.id)
    expect(next.requestId).toBeTruthy()
    expect(
      (await materialsPlan(s.ctx.orgId)).find((p) => p.productId === s.flour.id),
    ).toMatchObject({ requestedMilli: 50000, toRequestMilli: 50000 })
  })

  it("releases once and requests only the missing inputs when automatic purchasing is on", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { production: { requestShortagesOnRelease: true } })
    const w = await wo(s, "300")
    const result = await releaseWorkOrder(s.ctx, w.id)
    expect(result.workOrder.status).toBe("released")
    expect(result.requestId).toBeTruthy()
    await expect(releaseWorkOrder(s.ctx, w.id)).rejects.toThrow(/draft/i)
    expect(
      await db.select().from(purchaseRequisition).where(eq(purchaseRequisition.orgId, s.org.orgId)),
    ).toMatchObject([{ id: result.requestId, status: "approved" }])
    const lines = await db
      .select()
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, result.requestId!))
    expect(Object.fromEntries(lines.map((l) => [l.productId, l.quantityMilli]))).toEqual({
      [s.flour.id]: 50000,
      [s.yeast.id]: 1000,
    })
    expect(await onHand(s.flour.id)).toBe(100000)
  })

  it("finds shortages, plans made ones, and asks Purchasing for bought ones", async () => {
    const s = await setup()
    const sandwich = await createProduct(s.ctx, {
      sku: "SAND",
      name: "Sandwich",
      unit: "pcs",
      currency: "USD",
      cost: "0",
      price: "8",
    })
    await saveBom(s.ctx, sandwich.id, {
      outputQty: "1",
      components: [{ componentId: s.bread.id, quantity: "1" }],
    })
    await createWorkOrder(s.ctx, {
      productId: sandwich.id,
      quantity: "4",
      locationId: s.kitchen.id,
    })
    expect(
      (await materialsPlan(s.org.orgId)).find((p) => p.productId === s.bread.id)?.shortageMilli,
    ).toBe(4000)

    // Bread is made: plan a work order for it. Then it counts as coming in.
    const made = (await Promise.all([planSubassemblies(s.ctx), planSubassemblies(s.ctx)])).flat()
    expect(made.map((m) => [m.productId, m.quantityMilli, m.source])).toEqual([
      [s.bread.id, 4000, "planning"],
    ])
    expect(await planSubassemblies(s.ctx)).toEqual([])
    const plan = await materialsPlan(s.org.orgId)
    expect(plan.find((p) => p.productId === s.bread.id)).toMatchObject({
      inProductionMilli: 4000,
      shortageMilli: 0,
    })

    // A big bread run: 300 + 4 loaves need 152 kg flour (100 on hand) and 3.04 kg yeast (2 on hand).
    await createWorkOrder(s.ctx, {
      productId: s.bread.id,
      quantity: "300",
      locationId: s.kitchen.id,
    })
    await setFeatures(s.ctx, { modules: { purchasing: false } })
    await expect(requestShortages(s.ctx)).rejects.toThrow(/disabled|purchasing/i)
    expect(
      await db.select().from(purchaseRequisition).where(eq(purchaseRequisition.orgId, s.org.orgId)),
    ).toHaveLength(0)
    await setFeatures(s.ctx, { modules: { purchasing: true } })
    const req = await requestShortages(s.ctx)
    const lines = await db
      .select()
      .from(purchaseRequisitionLine)
      .where(eq(purchaseRequisitionLine.requisitionId, req!.id))
    expect(Object.fromEntries(lines.map((l) => [l.productId, l.quantityMilli]))).toEqual({
      [s.flour.id]: 52_000,
      [s.yeast.id]: 1040,
    })
  })

  it("makes ahead at the reorder point, and to order when a customer order is confirmed", async () => {
    const s = await setup()
    await db
      .update(product)
      .set({ reorderPointMilli: 5000, reorderQtyMilli: 20_000 })
      .where(eq(product.id, s.bread.id))
    const first = await workOrderForLowStock(s.org.orgId, s.bread.id)
    expect(first).toMatchObject({ source: "low_stock", quantityMilli: 20_000 })
    expect(await workOrderForLowStock(s.org.orgId, s.bread.id)).toBeNull()

    const cake = await createProduct(s.ctx, {
      sku: "CAKE",
      name: "Custom cake",
      unit: "pcs",
      currency: "USD",
      cost: "0",
      price: "40",
    })
    await saveBom(s.ctx, cake.id, {
      outputQty: "1",
      components: [{ componentId: s.flour.id, quantity: "1" }],
    })
    await db.update(product).set({ replenishment: "make_to_order" }).where(eq(product.id, cake.id))
    const c = await createCustomer(s.ctx, { kind: "person", name: "Mae", status: "active" })
    const order = await createOrder(s.ctx, {
      customerId: c.id,
      orderDate: new Date().toISOString().slice(0, 10),
      locationId: s.kitchen.id,
      currency: "USD",
      lines: [
        {
          productId: cake.id,
          description: "Custom cake",
          quantity: "2",
          unitPrice: "40",
          taxRate: "0",
        },
        {
          productId: s.flour.id,
          description: "Flour",
          quantity: "1",
          unitPrice: "3",
          taxRate: "0",
        },
      ],
    })
    await confirmOrder(s.ctx, order.id)
    await flushEvents(s.org.orgId)
    expect(
      await db.select().from(workOrder).where(eq(workOrder.salesOrderId, order.id)),
    ).toMatchObject([
      { source: "sales_order", productId: cake.id, quantityMilli: 2000, status: "draft" },
    ])
    await workOrdersForSalesOrder(s.org.orgId, order.id, null)
    const wos = await db
      .select()
      .from(workOrder)
      .where(and(eq(workOrder.orgId, s.org.orgId), eq(workOrder.salesOrderId, order.id)))
    expect(wos.map((w) => [w.productId, w.quantityMilli, w.source])).toEqual([
      [cake.id, 2000, "sales_order"],
    ])
  })

  it("keeps other organizations out", async () => {
    const s = await setup()
    const w = await wo(s, "10")
    const other = await newOrgOwner("Other")
    const octx = ctxOf(other.orgId, other)
    expect(await getWorkOrder(other.orgId, w.id)).toBeNull()
    await expect(releaseWorkOrder(octx, w.id)).rejects.toMatchObject({ status: 404 })
    await expect(
      createWorkOrder(octx, { productId: s.bread.id, quantity: "1", locationId: s.kitchen.id }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      saveBom(octx, s.bread.id, {
        outputQty: "1",
        components: [{ componentId: s.flour.id, quantity: "1" }],
      }),
    ).rejects.toMatchObject({ status: 400 })
    void issueStock
  })
})

it("reports a stock shortage on the output form without posting any part of the batch", async () => {
  const s = await setup()
  const w = await wo(s, "210")
  await releaseWorkOrder(s.ctx, w.id)
  s.org.client.asCurrentRequest()
  const result = await completeWorkOrderAction(w.id, { quantity: "210" })
  expect(result).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Only .*Flour at Kitchen/),
  })
  expect(result).not.toHaveProperty("fieldErrors")
  expect(await onHand(s.flour.id)).toBe(100000)
  expect(await onHand(s.bread.id)).toBe(0)
  const view = await getWorkOrder(s.org.orgId, w.id)
  expect(view?.materials.every((m) => m.issuedMilli === 0)).toBe(true)
  expect(view?.completions).toHaveLength(0)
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

  const w = await wo(s, "10")
  await releaseWorkOrder(s.ctx, w.id)
  const report = () => completeWorkOrderAction(w.id, { quantity: "10" })
  expect(await report()).toMatchObject({ ok: false, error: expect.stringMatching(/location/i) })
  expect(await onHand(s.bread.id)).toBe(0)
  expect(await onHand(s.flour.id)).toBe(100000)
  await grant(s.kitchen.id, 1)
  expect(await report()).toMatchObject({ ok: true })
  expect(await onHand(s.bread.id)).toBe(10000)
})
