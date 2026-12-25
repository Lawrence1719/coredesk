import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, issueStock, receiveStock } from "@templates/inventory"
import {
  confirmOrder,
  createOrder as createSale,
  fulfillOrder,
  getOrder,
  shippingReadiness,
} from "@templates/orders"
import { checkout, openShift, saveRegister } from "@templates/pos"
import {
  closeWorkOrder,
  completeWorkOrder,
  createWorkOrder,
  datedMaterials,
  getWorkOrder,
  issueMaterials,
  materialRegister,
  moveMaterial,
  productionReport,
  releaseWorkOrder,
  saveBom,
  saveShopPolicy,
  shopAccess,
} from "@templates/production"
import { createOrder, createSupplier, submitOrder } from "@templates/purchasing"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

async function fixture(stock = "12") {
  const owner = await newOrgOwner("Material workshop")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, { production: { consumption: "manual", costing: "materials" } })
  const site = await createLocation(ctx, { name: "Workshop" })
  const make = (name: string) =>
    createProduct(ctx, { name, sku: name, unit: "pcs", currency: "USD", cost: "2", price: "5" })
  const part = await make("Plate"),
    item = await make("Panel")
  await receiveStock(ctx, part.id, { locationId: site.id, quantity: stock, unitCost: "2" })
  await saveBom(ctx, item.id, {
    outputQty: "1",
    components: [{ componentId: part.id, quantity: "1" }],
    operations: [],
  })
  await saveShopPolicy(ctx, {
    preset: "basic",
    version: 0,
    cards: false,
    review: false,
    materials: true,
  })
  const order = async () => {
    const wo = await createWorkOrder(ctx, {
      locationId: site.id,
      productId: item.id,
      quantity: "10",
      dueOn: "2027-02-02",
    })
    await releaseWorkOrder(ctx, wo.id)
    return wo.id
  }
  const id = await order()
  const line = async (orderId = id) => (await materialRegister(ctx, orderId))[0]!
  const balance = async () =>
    (
      await db.execute(
        sql`select quantity_milli::int qty,reserved_milli::int held from stock_level where location_id=${site.id} and product_id=${part.id}`,
      )
    )[0]
  return { ctx, owner, site, part, item, order, id, line, balance }
}
it("serializes competing reservations, protects stock, spends its own hold on backflush", async () => {
  const { ctx, site, part, id, order, line, balance } = await fixture("10")
  const other = await order()
  const results = await Promise.allSettled(
    [id, other].map(async (wo) =>
      moveMaterial(ctx, wo, {
        action: "reserve",
        materialId: (await line(wo)).materialId,
        quantity: "10",
        key: randomUUID(),
        revision: 0,
      }),
    ),
  )
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect(await balance()).toEqual({ qty: 10000, held: 10000 })
  await expect(
    issueStock(ctx, part.id, { locationId: site.id, quantity: "1", reason: "sold" }),
  ).rejects.toThrow(/reserved/i)
  const till = await saveRegister(ctx, null, { name: "Till", locationId: site.id })
  await openShift(ctx, till.id, { openingFloat: "0" })
  await expect(
    checkout(ctx, {
      registerId: till.id,
      clientKey: randomUUID(),
      lines: [{ productId: part.id, quantity: "1" }],
      payments: [{ tender: "cash", amount: "10" }],
    }),
  ).rejects.toThrow(/reserved/i)
  await setFeatures(ctx, { production: { consumption: "backflush" } })
  const winner = results[0]?.status === "fulfilled" ? id : other
  await expect(
    completeWorkOrder(ctx, winner === id ? other : id, { quantity: "1" }),
  ).rejects.toThrow(/reserved/i)
  await completeWorkOrder(ctx, winner, { quantity: "4" })
  expect(await balance()).toEqual({ qty: 6000, held: 6000 })
  await completeWorkOrder(ctx, winner, { quantity: "6" })
  expect(await balance()).toEqual({ qty: 0, held: 0 })
})
it("issues twelve, absorbs ten, returns two once at their original cost and reconciles", async () => {
  const { ctx, owner, part, id, line, balance } = await fixture()
  const { materialId } = await line()
  await issueMaterials(ctx, id, { items: [{ materialId, quantity: "12" }] })
  const result = await completeWorkOrder(ctx, id, { quantity: "10" })
  expect(result.completion.materialCostCents).toBe(2000)
  expect(result.workOrder.status).toBe("in_progress")
  await expect(closeWorkOrder(ctx, id)).rejects.toThrow(/unused/i)
  const row = await line()
  expect(row).toMatchObject({ wipMilli: 2000, wipCents: 400, usedMilli: 10000 })
  expect((await productionReport(ctx, { order: id }))[0]?.cost).toMatchObject({
    materials: 2400,
    wip: 400,
    difference: 0,
  })
  await db.execute(sql`update product set cost_cents=600 where id=${part.id}`)
  const input = {
    action: "return",
    materialId,
    issueId: row.lots[0]!.id,
    quantity: "2",
    revision: row.revision,
    key: randomUUID(),
  } as const
  const member = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  await expect(moveMaterial(member, id, input)).rejects.toThrow()
  await expect(moveMaterial(ctx, id, { ...input, quantity: "3" })).rejects.toThrow(/unused/i)
  await Promise.all([moveMaterial(ctx, id, input), moveMaterial(ctx, id, input)])
  await expect(moveMaterial(ctx, id, { ...input, quantity: "1" })).rejects.toThrow()
  expect(
    (
      await db.execute(
        sql`select p.cost_cents::int current,m.unit_cost_cents::int original from stock_movement m join product p on p.id=m.product_id join production_material_event e on e.movement_id=m.id where e.kind='return' and p.id=${part.id}`,
      )
    )[0],
  ).toEqual({ current: 600, original: 200 })
  expect(await balance()).toEqual({ qty: 2000, held: 0 })
  expect(await line()).toMatchObject({ wipMilli: 0, wipCents: 0, returnedMilli: 2000 })
  expect((await productionReport(ctx, { order: id }))[0]?.cost).toMatchObject({
    materials: 2000,
    wip: 0,
    difference: 0,
  })
  await closeWorkOrder(ctx, id)
  expect(await getWorkOrder(ctx.orgId, id)).toMatchObject({
    materialCostCents: 2000,
    absorbedMaterialCents: 2000,
  })
})
it("nets dated demand once, respects site scope and keeps existing holds after an opt-out", async () => {
  const { ctx, owner, order, id, line, balance } = await fixture()
  await order()
  const clerk = await addMember(owner, "member")
  const other = await createLocation(ctx, { name: "Outlet" })
  await changeAccess(ctx, {
    type: "profile",
    id: clerk.memberId,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  const restricted = { user: clerk, orgId: ctx.orgId }
  const { materialId } = await line()
  const hold = {
    action: "reserve",
    materialId,
    quantity: "6",
    revision: 0,
    key: randomUUID(),
  } as const
  expect(await datedMaterials(restricted)).toEqual([])
  expect(await materialRegister(restricted, id)).toEqual([])
  await expect(moveMaterial(restricted, id, hold)).rejects.toThrow()
  expect(await datedMaterials(ctx, "2027-02-01")).toEqual([])
  expect((await datedMaterials(ctx)).map((d) => d.shortage)).toEqual([0, 8000])
  await moveMaterial(ctx, id, hold)
  await db.transaction(async (t) => {
    await t.execute(sql`select set_config('test.work_order',${id},true)`)
    await t.execute(
      sql.raw(readFileSync(new URL("../sql/material-control.sql", import.meta.url), "utf8")),
    )
  })
  await expect(
    moveMaterial(ctx, id, { ...hold, key: randomUUID(), quantity: "1" }),
  ).rejects.toThrow(/changed/)
  expect((await datedMaterials(ctx)).map((d) => d.shortage)).toEqual([0, 8000])
  await saveShopPolicy(ctx, {
    preset: "basic",
    cards: false,
    review: false,
    materials: false,
    version: 1,
  })
  expect(await shopAccess(ctx)).toMatchObject({ materials: false, showMaterials: true })
  expect(await materialRegister(ctx, await order())).toEqual([])
  await moveMaterial(ctx, id, {
    ...hold,
    action: "release",
    quantity: "2",
    revision: 1,
    key: randomUUID(),
  })
  await issueMaterials(ctx, id, { items: [{ materialId, quantity: "2", expectedRevision: 2 }] })
  expect(await balance()).toEqual({ qty: 10000, held: 2000 })
  expect(await line()).toMatchObject({ reservedMilli: 2000, wipMilli: 2000, freeMilli: 8000 })
})
it("uses only on-time inbound supply at the same site and expands an uncovered made component", async () => {
  const { ctx, site, part } = await fixture("1")
  const supplier = await createSupplier(ctx, {
    name: "Mill",
    currency: "USD",
    paymentTermsDays: 30,
    leadTimeDays: 5,
  })
  const other = await createLocation(ctx, { name: "Other" })
  const sheet = await createProduct(ctx, {
    name: "Sheet",
    sku: "Sheet",
    unit: "kg",
    currency: "USD",
    cost: "1",
    price: "3",
  })
  await saveBom(ctx, part.id, {
    outputQty: "1",
    components: [{ componentId: sheet.id, quantity: "2", scrapPercent: 10 }],
    operations: [],
  })
  await db.execute(
    sql`update product set preferred_supplier_id=${supplier.id} where id=${sheet.id}`,
  )
  for (const [locationId, expectedOn] of [
    [site.id, "2027-02-02"],
    [other.id, "2027-02-01"],
    [site.id, "2027-02-03"],
  ] as const) {
    const po = await createOrder(ctx, {
      supplierId: supplier.id,
      locationId,
      orderDate: "2027-01-15",
      expectedOn,
      currency: "USD",
      lines: [{ productId: sheet.id, quantity: "3", unitCost: "1" }],
    })
    await submitOrder(ctx, po.id)
  }
  const plan = await datedMaterials(ctx)
  expect(plan).toMatchObject([
    { name: "Plate", need: 10000, shortage: 9000 },
    { name: "Sheet", need: 19800, expected: 3000, shortage: 16800, orderBy: "2027-01-28" },
  ])
})
it("tracks fractional issue value across partial returns, refuses stale picks and scopes workflow actions", async () => {
  const { ctx, owner, id, part, line } = await fixture()
  const { materialId } = await line()
  await db.execute(sql`update product set cost_cents=1 where id=${part.id}`)
  for (const quantity of ["0.334", "0.333", "0.333"])
    await issueMaterials(ctx, id, { items: [{ materialId, quantity }] })
  const row = await line()
  expect(row).toMatchObject({ wipCents: 1, wipMilli: 1000 })
  const lot = row.lots.find((l) => l.cents === 1)!
  for (const quantity of ["0.1", "0.233"])
    await moveMaterial(ctx, id, {
      action: "return",
      quantity,
      materialId,
      issueId: lot.id,
      key: randomUUID(),
      revision: (await line()).revision,
    })
  expect(await line()).toMatchObject({ wipCents: 0, wipMilli: 667 })
  await expect(
    issueMaterials(ctx, id, {
      items: [{ materialId, quantity: "1", expectedRevision: row.revision }],
    }),
  ).rejects.toThrow(/changed/)
  const flow = await loadWorkflow("production")
  expect(flow.flow?.steps.find((s) => s.id === "return")?.href).toBe("/production/materials")
  await addMember(owner, "member")
  const member = await loadWorkflow("production")
  expect(member.flow?.steps.find((s) => s.id === "reserve")?.href).toBe("/production/materials")
  expect(member.flow?.steps.find((s) => s.id === "return")?.href).toBeNull()
})

it("shows free stock by dispatch site and rechecks a new production hold before shipping", async () => {
  const { ctx, site, part, id, line, balance } = await fixture()
  const other = await createLocation(ctx, { name: "Depot" })
  const buyer = await createCustomer(ctx, { name: "Buyer", kind: "company", status: "active" })
  const goods = { productId: part.id, description: "Plate", quantity: "1.5", unitPrice: "5" }
  const sale = await createSale(ctx, {
    customerId: buyer.id,
    locationId: site.id,
    orderDate: "2026-12-26",
    currency: "USD",
    lines: [goods, { description: "Freight", quantity: "1", unitPrice: "1" }, goods],
  })
  const check = () => shippingReadiness(ctx, sale.id)
  expect(await check()).toEqual({})
  await confirmOrder(ctx, sale.id)
  expect(await check()).toMatchObject({
    [site.id]: [],
    [other.id]: [{ sku: part.sku, requiredMilli: 3000, freeMilli: 0, shortMilli: 3000 }],
  })
  await moveMaterial(ctx, id, {
    action: "reserve",
    materialId: (await line()).materialId,
    quantity: "10",
    key: randomUUID(),
    revision: 0,
  })
  await expect(fulfillOrder(ctx, sale.id)).rejects.toThrow(/reserved/i)
  expect(await balance()).toEqual({ qty: 12000, held: 10000 })
  expect((await getOrder(ctx, sale.id)).lines.map((l) => l.available)).toEqual([2000, null, 2000])
  expect((await check())[site.id]).toMatchObject([
    { sku: part.sku, requiredMilli: 3000, freeMilli: 2000, heldMilli: 10000, shortMilli: 1000 },
  ])
  await receiveStock(ctx, part.id, { locationId: other.id, quantity: "3" })
  expect((await check())[other.id]).toEqual([])
  await fulfillOrder(ctx, sale.id, { locationId: other.id })
  expect(await check()).toEqual({})
  expect(await balance()).toEqual({ qty: 12000, held: 10000 })
  expect((await getOrder(ctx, sale.id)).lines[0]?.available).toBe(0)
})
