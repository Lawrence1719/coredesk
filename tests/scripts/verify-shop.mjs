import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { context, disconnect, review } from "./fixture.mjs"
import { inventory, pos } from "./services.mjs"

const ctx = await context("shop")
await pos.updatePosSettings(ctx, { receiptPrefix: "POS", currency: "PHP", timeZone: "Asia/Manila" })
const location = await inventory.createLocation(ctx, { name: "Front" })
const product = await inventory.createProduct(ctx, {
  name: "Coffee",
  sku: "BAG",
  currency: "PHP",
  unit: "bag",
  price: "100",
})
await inventory.receiveStock(ctx, product.id, { locationId: location.id, quantity: "10" })
const quantity = async () => (await inventory.getProduct(ctx, product.id)).onHandMilli
assert.equal(await quantity(), 10000)
const till = await pos.saveRegister(ctx, null, { name: "Counter", locationId: location.id })
const shift = await pos.openShift(ctx, till.id, { openingFloat: "0" })
const input = {
  registerId: till.id,
  clientKey: randomUUID(),
  lines: [{ productId: product.id, quantity: "3" }],
  payments: [{ tender: "cash", amount: "300" }],
}
const before = (await inventory.getProduct(ctx, product.id)).levels[0].movementVersion
await assert.rejects(pos.checkout(ctx, { ...input, expectedTotalCents: 29900 }), /total changed/)
assert.equal(await quantity(), 10000)
const { sale } = await pos.checkout(ctx, input)
await assert.rejects(
  inventory.countStock(ctx, product.id, {
    locationId: location.id,
    counted: "10",
    expectedVersion: before,
  }),
  /count again/,
)
assert.equal((await pos.checkout(ctx, input)).replay, true)
assert.equal(await quantity(), 7000)
const [line] = (await pos.getSale(ctx, sale.id)).lines
await review(ctx, "pos_refund", (id) =>
  pos.refundSale(
    ctx,
    sale.id,
    {
      registerId: till.id,
      tender: "cash",
      reason: "Unopened",
      restock: true,
      lines: [{ lineId: line.id, quantity: "1" }],
    },
    id,
  ),
)
assert.equal(await quantity(), 8000)
await pos.closeShift(ctx, shift.id, { countedCash: "200" })
assert.equal((await pos.shiftReport(ctx, shift.id)).shift.varianceCents, 0)
console.log("Shop: received 10, sold 3, retried, returned 1, stock 8 and drawer 200 passed")
await disconnect()
