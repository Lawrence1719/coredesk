import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import {
  checkout,
  getSale,
  openShift,
  refundSale,
  saveRegister,
  updatePosSettings,
} from "@templates/pos"
import { parseRange } from "@templates/reports"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { posPerformance } from "@/lib/pos-performance"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

const report = () => posPerformance(parseRange("7d"))
async function shop(enabled = true, inclusive = true) {
  const user = await newOrgOwner("Journal")
  user.client.asCurrentRequest()
  const ctx = { orgId: user.orgId, user }
  const toggle = (posJournal: boolean) => setFeatures(ctx, { automation: { posJournal } })
  await setFeatures(ctx, {
    modules: planModules(["inventory", "pos"]).modules,
    business: { timeZone: "Asia/Manila" },
  })
  if (enabled) await toggle(true)
  await updatePosSettings(ctx, {
    currency: "USD",
    receiptPrefix: "R-",
    taxRate: "12",
    maxDiscount: "10",
    pricesIncludeTax: inclusive,
    timeZone: "Asia/Manila",
  })
  const loc = await createLocation(ctx, { name: "Store" })
  const item = await createProduct(ctx, {
    name: "Beans",
    sku: "B",
    unit: "kg",
    currency: "USD",
    price: "10",
    cost: "3.33",
  })
  await receiveStock(ctx, item.id, { locationId: loc.id, quantity: "10" })
  const till = await saveRegister(ctx, null, { name: "Front", locationId: loc.id })
  await openShift(ctx, till.id, { openingFloat: "50" })
  const input = {
    registerId: till.id,
    clientKey: randomUUID(),
    lines: [{ productId: item.id, quantity: "1.5", discount: "10" }],
    payments: [
      { tender: "card" as const, amount: "5" },
      { tender: "cash" as const, amount: "20" },
    ],
  }
  const refund = async (id: string, restock = true) => {
    const line = (await getSale(ctx, id)).lines[0]!
    return refundSale(ctx, id, {
      registerId: till.id,
      tender: "cash",
      reason: "Returned goods",
      restock,
      lines: [{ lineId: line.id, quantity: "0.5" }],
    })
  }
  return { ctx, input, refund, toggle, loc }
}

it.each([true, false])(
  "reconciles split payments, discounts, fractional returns and tax (inclusive: %s)",
  async (inclusive) => {
    const { ctx, input, refund } = await shop(true, inclusive)
    const [a, b] = await Promise.all([checkout(ctx, input), checkout(ctx, input)])
    expect(a.sale.id).toEqual(b.sale.id)
    expect([a.replay, b.replay].sort()).toEqual([false, true])
    const first = await report()
    expect(first?.timeZone).toBe("Asia/Manila")
    expect(first?.totals).toMatchObject([
      {
        netSales: inclusive ? 1205 : 1350,
        tax: inclusive ? 145 : 162,
        knownCost: 500,
        grossProfit: inclusive ? 705 : 850,
      },
    ])
    const tenders =
      await db.execute(sql`select account,amount_cents::int cents from pos_journal_line
    where org_id=${ctx.orgId} and account in ('cash','card') order by account`)
    expect([...tenders]).toEqual([
      { account: "card", cents: 500 },
      { account: "cash", cents: inclusive ? 850 : 1012 },
    ])
    await refund(a.sale.id)
    await refund(a.sale.id)
    expect((await report())?.totals[0]?.knownCost).toBe(167)
    await refund(a.sale.id)
    expect((await report())?.totals).toMatchObject([
      { netSales: 0, tax: 0, knownCost: 0, grossProfit: 0 },
    ])
    await expect(refund(a.sale.id)).rejects.toThrow()
  },
)

it("separates services, keeps cost on a non-restocked refund and withholds incomplete profit", async () => {
  const { ctx, input, refund, loc } = await shop()
  const service = { description: "Wrapping", quantity: "1", unitPrice: "1.12" }
  const { sale } = await checkout(ctx, { ...input, lines: [...input.lines, service] })
  expect((await report())?.totals).toMatchObject([
    { netSales: 1305, trackedSales: 1205, knownCost: 500, grossProfit: 705 },
  ])
  await refund(sale.id, false)
  expect((await report())?.totals[0]?.knownCost).toBe(500)
  const item = await createProduct(ctx, {
    name: "Unknown",
    sku: "U",
    unit: "pc",
    currency: "USD",
    price: "1",
  })
  await receiveStock(ctx, item.id, { locationId: loc.id, quantity: "1" })
  const sell = {
    ...input,
    clientKey: randomUUID(),
    payments: [{ tender: "cash" as const, amount: "1" }],
    lines: [{ productId: item.id, quantity: "1" }],
  }
  const missing = await checkout(ctx, sell)
  await expect(checkout(ctx, { ...sell, clientKey: randomUUID() })).rejects.toThrow()
  expect((await report())?.totals).toMatchObject([
    { missing: 1, knownCost: 500, grossProfit: null, review: missing.sale.id },
  ])
})

it("never backfills; reports gaps across activation and pauses without blocking returns", async () => {
  const { ctx, input, refund, toggle } = await shop(false)
  const before = await checkout(ctx, input)
  expect(await report()).toBeNull()
  await toggle(true)
  expect((await report())?.totals).toEqual([])
  await refund(before.sale.id)
  expect((await report())?.totals).toMatchObject([
    { skipped: 1, grossProfit: null, review: before.sale.id },
  ])
  const sold = await checkout(ctx, { ...input, clientKey: randomUUID() })
  await toggle(false)
  await refund(sold.sale.id)
  expect(await report()).toBeNull()
  await toggle(true)
  await refund(sold.sale.id)
  expect((await report())?.totals).toMatchObject([
    { skipped: 2, knownCost: 334, grossProfit: null },
  ])
})

it("seals the journal, rejects underpayment at commit and excludes scoped finance readers", async () => {
  const { ctx, input, loc } = await shop()
  await checkout(ctx, input)
  const other = await newOrgOwner("Other")
  const rules = readFileSync(new URL("./pos-journal-rules.sql", import.meta.url), "utf8")
  await expect(
    db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('test.journal_org',${ctx.orgId},true),set_config('test.other_org',${other.orgId},true)`,
      )
      await tx.execute(sql.raw(rules))
      throw new Error("rollback completed assertions")
    }),
  ).rejects.toThrow("rollback completed assertions")
  const admin = await addMember(ctx.user, "admin")
  admin.client.asCurrentRequest()
  expect((await report())?.totals).toHaveLength(1)
  await changeAccess(ctx, {
    type: "profile",
    id: admin.memberId,
    revision: 0,
    grants: [{ kind: "location", target: loc.id, rights: JOBS["Stock clerk"]! }],
  })
  expect(await report()).toBeNull()
})
