import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { catalogPage, changeCatalogItem, createCatalogItem } from "@templates/catalog"
import { db } from "@templates/db"
import { moneyEntry, posJournal, posJournalLine } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import {
  checkout,
  closeShift,
  getRegister,
  getSale,
  listRegisters,
  listSales,
  openShift,
  refundSale,
  saveRegister,
  shiftReport,
  tillCatalog,
} from "@templates/pos"
import { context, disconnect, review } from "./fixture.mjs"

const ctx = await context("pos")
await setFeatures(ctx, { automation: { posJournal: true } })
const item = await createCatalogItem(ctx, {
  kind: "service",
  name: "Repair",
  sku: "FIX",
  price: "15",
  currency: "USD",
  unit: "hour",
})
const till = await saveRegister(ctx, null, { name: "Counter" })
assert.equal((await listRegisters(ctx)).length, 1)
assert.equal((await getRegister(ctx, till.id)).location, null)
const shift = await openShift(ctx, till.id, { openingFloat: "5" })
const menu = await tillCatalog(ctx, till.id)
assert.equal(menu.products[0].onHandMilli, null)
assert.equal(menu.products[0].id, item.id)
const request = {
  registerId: till.id,
  clientKey: randomUUID(),
  lines: [{ catalogItemId: item.id, quantity: "2", unitPrice: "0.01" }],
  payments: [{ tender: "cash", amount: "30" }],
}
await assert.rejects(
  checkout(ctx, { ...request, lines: [{ productId: item.id, quantity: "1" }] }),
  /Inventory is disabled/,
)
const { sale } = await checkout(ctx, request)
assert.equal(sale.totalCents, 3000)
assert.equal((await checkout(ctx, request)).replay, true)
assert.equal((await listSales(ctx, { q: sale.number })).total, 1)
const receipt = await getSale(ctx, sale.id)
assert.equal(receipt.lines[0].sku, "FIX")
assert.equal(receipt.lines[0].productId, null)
const change = async (change) => {
  const { rows } = await catalogPage(ctx, "USD", { page: 1 })
  await changeCatalogItem(ctx, { id: item.id, version: rows[0].version, currency: "USD", change })
}
await change({ action: "edit", fields: { name: "Repair", price: "20" } })
await assert.rejects(
  checkout(ctx, {
    ...request,
    clientKey: randomUUID(),
    lines: [{ catalogItemId: item.id, quantity: "2", expectedPriceCents: 1500 }],
  }),
  /price changed/,
)
await change({ action: "archive" })
assert.equal((await tillCatalog(ctx, till.id)).products.length, 0)
assert.equal((await getSale(ctx, sale.id)).lines[0].unitPriceCents, 1500)
const refund = await review(ctx, "pos_refund", (id) =>
  refundSale(
    ctx,
    sale.id,
    {
      registerId: till.id,
      tender: "cash",
      reason: "Returned",
      restock: true,
      lines: [{ lineId: receipt.lines[0].id, quantity: "1" }],
    },
    id,
  ),
)
await change({ action: "restore" })
assert.equal((await tillCatalog(ctx, till.id)).products[0].priceCents, 2000)
assert.equal(refund.restocked, false)
assert.equal(refund.amountCents, 1500)
await closeShift(ctx, shift.id, { countedCash: "20" })
assert.equal((await shiftReport(ctx, shift.id)).shift.varianceCents, 0)
assert.equal((await db.select().from(posJournal)).length, 2)
const postings = await db.select().from(posJournalLine)
assert.equal(
  postings.some((row) => row.account === "cogs" || row.missingCost),
  false,
)
assert.equal(
  postings.reduce((net, row) => net + row.amountCents, 0),
  0,
)
const entries = await db.select().from(moneyEntry)
assert.deepEqual(
  entries.map((e) => e.amountCents).sort((a, b) => a - b),
  [-1500, 3000],
)
console.log(
  "POS: catalog, no warehouse, server price, replay, receipt, reviewed refund, drawer and ledger passed",
)
await disconnect()
