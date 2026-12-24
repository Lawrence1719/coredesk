import assert from "node:assert/strict"
import {
  countStock,
  createLocation,
  createProduct,
  getProduct,
  issueStock,
  receiveStock,
  reorderList,
  transferStock,
} from "@templates/inventory"
import { context, disconnect, review } from "./fixture.mjs"

const ctx = await context("inventory")
const a = await createLocation(ctx, { name: "Front" })
const b = await createLocation(ctx, { name: "Back" })
const item = await createProduct(ctx, {
  sku: "ABC",
  name: "Beans",
  currency: "USD",
  unit: "kg",
  reorderPoint: "9",
})
await receiveStock(ctx, item.id, { locationId: a.id, quantity: "10" })
await transferStock(ctx, item.id, { fromLocationId: a.id, toLocationId: b.id, quantity: "4" })
for (const [locationId, counted] of [
  [a.id, "6"],
  [b.id, "4"],
])
  await countStock(ctx, item.id, { locationId, counted })
await assert.rejects(issueStock(ctx, item.id, { locationId: b.id, quantity: "5", reason: "sold" }))
const { levels } = await getProduct(ctx, item.id)
assert.deepEqual(levels.map((row) => row.quantityMilli).sort(), [4000, 6000])
await issueStock(ctx, item.id, { locationId: b.id, quantity: "1", reason: "sold" })
await assert.rejects(
  countStock(ctx, item.id, {
    locationId: b.id,
    counted: "4",
    expectedVersion: levels.find((row) => row.locationId === b.id).movementVersion,
  }),
  /count again/,
)
assert.equal((await reorderList(ctx))[0].sku, "ABC")
await review(ctx, "stock_variance", (id) =>
  countStock(ctx, item.id, { locationId: b.id, counted: "2" }, id),
)
assert.equal(
  (await getProduct(ctx, item.id)).levels.find((l) => l.locationId === b.id).quantityMilli,
  2000,
)
console.log(
  "Inventory: reviewed variance, receive, transfer, count, reject oversell and flag low stock passed",
)
await disconnect()
