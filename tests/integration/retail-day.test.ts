import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { catalogPage, changeCatalogItem, createCatalogItem } from "@templates/catalog"
import { planModules } from "@templates/core/modules"
import { setFeatures } from "@templates/features"
import {
  countStock,
  createLocation,
  createProduct,
  getProduct,
  issueStock,
  receiveStock,
} from "@templates/inventory"
import { checkout, getSale, listSales, openShift, saveRegister, tillCatalog } from "@templates/pos"
import { expect, it, vi } from "vitest"
import { changeCatalogItemAction } from "@/app/actions/pos"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))
const tea = { name: "Tea", sku: "TEA", price: "5", unit: "bag", currency: "USD" as const }
async function store(modules: ("inventory" | "pos")[]) {
  const user = await newOrgOwner("Market")
  const ctx = { orgId: user.orgId, user }
  await setFeatures(ctx, { modules: planModules(modules).modules, business: { currency: "USD" } })
  user.client.asCurrentRequest()
  return ctx
}

it("inventory alone rejects a count after offsetting movements, but not another location's activity", async () => {
  const ctx = await store(["inventory"])
  const a = await createLocation(ctx, { name: "Counter" }),
    b = await createLocation(ctx, { name: "Store room" })
  const item = await createProduct(ctx, tea)
  const levels = async () => (await getProduct(ctx, item.id)).levels
  const version = (await levels()).find((l) => l.locationId === a.id)!.movementVersion
  const count = { locationId: a.id, counted: "0", expectedVersion: version }
  await receiveStock(ctx, item.id, { locationId: b.id, quantity: "5" })
  await countStock(ctx, item.id, count)
  const expectedVersion = (await levels()).find((l) => l.locationId === a.id)!.movementVersion
  await receiveStock(ctx, item.id, { locationId: a.id, quantity: "1" })
  await issueStock(ctx, item.id, { locationId: a.id, quantity: "1", reason: "used" })
  await expect(countStock(ctx, item.id, { ...count, expectedVersion })).rejects.toThrow(
    /count again/,
  )
  expect((await getProduct(ctx, item.id)).movements).toHaveLength(4)
})

it("POS alone does not silently reduce change when the displayed price is out of date", async () => {
  const ctx = await store(["pos"])
  const item = await createCatalogItem(ctx, { ...tea, kind: "good" })
  const till = await saveRegister(ctx, null, { name: "Counter" })
  await openShift(ctx, till.id, { openingFloat: "0" })
  const input = {
    registerId: till.id,
    clientKey: randomUUID(),
    lines: [{ catalogItemId: item.id, quantity: "1", expectedPriceCents: 400 }],
    payments: [{ tender: "cash" as const, amount: "10" }],
  }
  await expect(checkout(ctx, input)).rejects.toThrow(/price changed/i)
  expect((await listSales(ctx)).total).toBe(0)
})

it("an intervening till sale invalidates the shelf count and a stale basket cannot move stock", async () => {
  const ctx = await store(["inventory", "pos"])
  const location = await createLocation(ctx, { name: "Front" })
  const item = await createProduct(ctx, tea)
  await receiveStock(ctx, item.id, { locationId: location.id, quantity: "3" })
  const expectedVersion = (await getProduct(ctx, item.id)).levels[0]!.movementVersion
  const till = await saveRegister(ctx, null, { name: "Counter", locationId: location.id })
  await openShift(ctx, till.id, { openingFloat: "0" })
  const input = {
    registerId: till.id,
    clientKey: randomUUID(),
    lines: [{ productId: item.id, quantity: "1", expectedPriceCents: 500 }],
    payments: [{ tender: "cash" as const, amount: "10" }],
  }
  await expect(checkout(ctx, { ...input, expectedTotalCents: 400 })).rejects.toThrow(
    /total changed/i,
  )
  await checkout(ctx, { ...input, expectedTotalCents: 500 })
  await expect(
    countStock(ctx, item.id, { locationId: location.id, counted: "3", expectedVersion }),
  ).rejects.toThrow(/count again/)
  expect((await getProduct(ctx, item.id)).onHandMilli).toBe(2000)
  expect((await listSales(ctx)).total).toBe(1)
})

it("managers can reprice and retire an item without changing past receipts or accepting stale edits", async () => {
  const ctx = await store(["pos"])
  const item = await createCatalogItem(ctx, { ...tea, kind: "service" })
  const till = await saveRegister(ctx, null, { name: "Counter" })
  await openShift(ctx, till.id, { openingFloat: "0" })
  const input = {
    registerId: till.id,
    clientKey: randomUUID(),
    lines: [{ catalogItemId: item.id, quantity: "1", expectedPriceCents: 500 }],
    payments: [{ tender: "cash" as const, amount: "10" }],
  }
  const { sale } = await checkout(ctx, input)
  const listing = () => catalogPage(ctx, "USD", { page: 1, q: "tea" })
  const args = async () => ({
    id: item.id,
    currency: tea.currency,
    version: (await listing()).rows[0]!.version,
  })
  const edit = {
    ...(await args()),
    change: {
      action: "edit" as const,
      fields: {
        name: "Green tea",
        price: "6",
        barcode: "001234",
        category: "Tea",
        description: "Fresh",
      },
    },
  }
  const staff = await addMember(ctx.user, "member")
  staff.client.asCurrentRequest()
  expect((await changeCatalogItemAction(ctx.orgId, edit)).ok).toBe(false)
  const other = await newOrgOwner("Other")
  other.client.asCurrentRequest()
  expect((await changeCatalogItemAction(other.orgId, edit)).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await changeCatalogItemAction(ctx.orgId, edit)).ok).toBe(true)
  expect((await changeCatalogItemAction(ctx.orgId, edit)).ok).toBe(false)
  expect((await catalogPage(ctx, "USD", { page: 1, q: "001234" })).rows[0]).toMatchObject({
    priceCents: 600,
    name: "Green tea",
  })
  await expect(checkout(ctx, { ...input, clientKey: randomUUID() })).rejects.toThrow(
    /price changed/i,
  )
  const archive = { ...(await args()), change: { action: "archive" as const } }
  const race = await Promise.allSettled([
    changeCatalogItem(ctx, archive),
    changeCatalogItem(ctx, archive),
  ])
  expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  expect((await tillCatalog(ctx, till.id)).products).toHaveLength(0)
  await expect(checkout(ctx, { ...input, clientKey: randomUUID() })).rejects.toThrow()
  expect((await checkout(ctx, input)).replay).toBe(true)
  expect((await getSale(ctx, sale.id)).lines[0]).toMatchObject({
    unitPriceCents: 500,
    description: "Tea",
  })
  await changeCatalogItem(ctx, { ...(await args()), change: { action: "restore" } })
  expect((await tillCatalog(ctx, till.id)).products[0]?.priceCents).toBe(600)
})

it("rejects invalid prices, reserved barcodes, business switches and writes after POS is disabled", async () => {
  const ctx = await store(["pos"])
  const first = await createCatalogItem(ctx, { ...tea, kind: "good", barcode: "00123" })
  await createCatalogItem(ctx, { ...tea, kind: "service", sku: "SVC", barcode: "00456" })
  // Both names match "TEA"; the UUID tie-breaker can put either row first.
  const entry = (await catalogPage(ctx, "USD", { page: 1, q: first.sku })).rows.find(
    (row) => row.id === first.id,
  )!
  const edit = (price: string, barcode = "00123") => ({
    id: first.id,
    currency: "USD",
    version: entry.version,
    change: { action: "edit" as const, fields: { name: "Tea", price, barcode } },
  })
  expect(await changeCatalogItemAction(ctx.orgId, edit("1,50"))).toMatchObject({
    ok: false,
    fieldErrors: { price: expect.any(String) },
  })
  expect(await changeCatalogItemAction(ctx.orgId, edit("4", "00456"))).toMatchObject({
    ok: false,
    fieldErrors: { barcode: expect.any(String) },
  })
  expect((await changeCatalogItemAction(randomUUID(), edit("6"))).ok).toBe(false)
  expect((await catalogPage(ctx, "USD", { page: 1, q: "00123" })).rows[0]?.priceCents).toBe(500)
  await setFeatures(ctx, { modules: { pos: false } })
  expect((await changeCatalogItemAction(ctx.orgId, edit("6"))).ok).toBe(false)
  await expect(changeCatalogItem(ctx, edit("6"))).rejects.toThrow(/disabled/)
})
