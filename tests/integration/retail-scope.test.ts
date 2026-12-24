import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { awaitingExecution, createRule, decide, inbox, listRequests } from "@templates/approvals"
import { can } from "@templates/auth/guards"
import { db } from "@templates/db"
import { scopedAccess } from "@templates/db/scope"
import {
  createLocation,
  createProduct,
  getProduct,
  inventorySummary,
  listLocations,
  listProducts,
  movementsCsv,
  receiveStock,
  transferStock,
} from "@templates/inventory"
import { entriesFor } from "@templates/ledger"
import {
  checkout,
  getSale,
  listRegisters,
  listShifts,
  openShift,
  salesSummary,
  saveRegister,
} from "@templates/pos"
import { sql } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { completeReviewAction } from "@/app/actions/approvals"
import { countAction, transferAction } from "@/app/actions/inventory"
import { openShiftAction, refundAction } from "@/app/actions/pos"
import { accessSettings, changeAccess } from "@/lib/retail-access"
import { type Assignment, JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))

async function fixture() {
  const owner = await newOrgOwner("Market")
  const orgId = owner.orgId
  const ctx = { orgId, user: owner }
  const a = await createLocation(ctx, { name: "North shelf" })
  const b = await createLocation(ctx, { name: "South shelf" })
  const north = await saveRegister(ctx, null, { name: "North till", locationId: a.id })
  const south = await saveRegister(ctx, null, { name: "South till", locationId: b.id })
  const branch = await changeAccess(ctx, { type: "branch", name: "North" })
  for (const [kind, id] of [
    ["register", north.id],
    ["location", a.id],
  ] as const)
    await changeAccess(ctx, { type: "site", kind, id, before: null, branch })
  const item = await createProduct(ctx, {
    name: "Milk",
    sku: "ABC",
    unit: "bottle",
    currency: "USD",
    price: "4",
    cost: "2",
  })
  await receiveStock(ctx, item.id, { locationId: a.id, quantity: "10" })
  await receiveStock(ctx, item.id, { locationId: b.id, quantity: "20" })
  async function staff(grants: Assignment[]) {
    const user = await addMember(owner, "member")
    const member = (await accessSettings(ctx)).people.find((m) => m.email === user.email)!
    let revision = 0
    async function assign(next: Assignment[]) {
      await changeAccess(ctx, { type: "profile", id: member.id, revision, grants: next })
      revision++
    }
    await assign(grants)
    return { orgId, user, assign, id: member.id }
  }
  return { ctx, branch, a, b, item, north, south, staff }
}

const rule = { name: "Site review", steps: [{ approverType: "role", approverRole: "assigned" }] }
const assignment = (
  target: string,
  job: string,
  kind: Assignment["kind"] = "branch",
): Assignment => ({ kind, target, rights: JOBS[job]! })

it("restricts the owner editor by tenant and revision, and empty scopes do not restore account rights", async () => {
  const { ctx, branch, staff, north } = await fixture()
  const cashier = await staff([assignment(branch, "Cashier")])
  expect((await accessSettings(ctx)).people[0]?.grants).toEqual([assignment(branch, "Cashier")])
  await expect(changeAccess(cashier, { type: "branch", name: "No" })).rejects.toThrow("Only owners")
  const other = await newOrgOwner("Other")
  const foreign = await createLocation(
    { orgId: other.orgId, user: other },
    { name: "Not our warehouse" },
  )
  await expect(cashier.assign([assignment(foreign.id, "Stock clerk", "location")])).rejects.toThrow(
    "unavailable",
  )
  await expect(
    changeAccess(ctx, { type: "profile", id: cashier.id, grants: [], revision: 0 }),
  ).rejects.toThrow("unavailable")
  expect((await scopedAccess(cashier, "pos.sell", north.id)).allowed).toBe(true)
  await cashier.assign([])
  cashier.user.client.asCurrentRequest()
  expect(await can({ pos: ["sell"] })).toBe(false)
  expect(await can({ inventory: ["move"] })).toBe(false)
  expect((await openShiftAction(north.id, { openingFloat: "0" })).ok).toBe(false)
  await changeAccess(ctx, { type: "profile", id: cashier.id, revision: 2, grants: null })
  expect(await can({ pos: ["sell"] })).toBe(true)
})

it("filters stock reads, CSV and totals, checks both endpoints and splits request, review and execution", async () => {
  const { ctx, branch, staff, a, b, item } = await fixture()
  const clerk = await staff([assignment(branch, "Stock clerk")])
  const reviewer = await staff([assignment(a.id, "Inventory controller", "location")])
  const operator = await staff([assignment(a.id, "Count operator", "location")])
  expect((await listLocations(clerk)).map((l) => l.id)).toEqual([a.id])
  expect((await listProducts(clerk)).rows[0]?.onHandMilli).toBe(10000)
  expect((await inventorySummary(clerk)).value[0]?.cents).toBe(2000)
  expect(await movementsCsv(clerk)).not.toContain("South shelf")
  clerk.user.client.asCurrentRequest()
  const transfer = { fromLocationId: a.id, toLocationId: b.id, quantity: "1" }
  expect((await transferAction(item.id, transfer)).ok).toBe(false)
  const count = { locationId: a.id, counted: "8" }
  expect((await countAction(item.id, count)).ok).toBe(false)
  expect((await countAction(item.id, { locationId: a.id, counted: "10" })).ok).toBe(true)
  await createRule(ctx, { ...rule, docType: "stock_variance" })
  const r = await countAction(item.id, count)
  if (!r.ok || !r.pendingReview) throw new Error(JSON.stringify(r))
  const id = r.pendingReview
  // A review at another location for this same product must not block, leak or be consumed.
  ctx.user.client.asCurrentRequest()
  const south = await countAction(item.id, { locationId: b.id, counted: "19" })
  if (!south.ok || !south.pendingReview) throw new Error(JSON.stringify(south))
  expect((await inbox(reviewer)).map((r) => r.id)).toEqual([id])
  clerk.user.client.asCurrentRequest()
  expect(await inbox(ctx)).toHaveLength(0)
  expect(await inbox(operator)).toHaveLength(0)
  expect(await awaitingExecution(operator)).toHaveLength(0)
  await reviewer.assign([assignment(b.id, "Inventory controller", "location")])
  await expect(decide(reviewer, id, { approved: true })).rejects.toMatchObject({ status: 403 })
  await reviewer.assign([assignment(branch, "Inventory controller")])
  await decide(reviewer, id, { approved: true })
  expect((await listRequests(ctx.orgId, { requesterId: clerk.user.id }))[0]?.canExecute).toBe(false)
  expect((await completeReviewAction(id)).ok).toBe(false)
  reviewer.user.client.asCurrentRequest()
  expect((await completeReviewAction(id)).ok).toBe(false)
  expect((await awaitingExecution(operator)).map((r) => r.id)).toEqual([id])
  operator.user.client.asCurrentRequest()
  expect(await completeReviewAction(id)).toEqual({ ok: true })
  expect((await completeReviewAction(id)).ok).toBe(false)
  expect((await getProduct(clerk, item.id)).onHandMilli).toBe(8000)
  await clerk.assign([
    assignment(branch, "Stock clerk"),
    assignment(b.id, "Stock clerk", "location"),
  ])
  await transferStock(clerk, item.id, transfer)
  expect((await getProduct(ctx, item.id)).onHandMilli).toBe(28000)
})

it("never combines privileges across tills and permits only the linked sale and return to move stock", async () => {
  const { ctx, branch, staff, a, north, south, item } = await fixture()
  const cashier = await staff([
    assignment(branch, "Cashier"),
    assignment(south.id, "Shift supervisor", "register"),
  ])
  const supervisor = await staff([assignment(branch, "Shift supervisor")])
  await expect(openShift(cashier, south.id, { openingFloat: "0" })).rejects.toMatchObject({
    status: 403,
  })
  await expect(
    receiveStock(cashier, item.id, { locationId: a.id, quantity: "1" }),
  ).rejects.toMatchObject({ status: 403 })
  await openShift(ctx, south.id, { openingFloat: "5" })
  await openShift(cashier, north.id, { openingFloat: "0" })
  const sell = (who: typeof ctx | typeof cashier, registerId: string) =>
    checkout(who, {
      registerId,
      clientKey: randomUUID(),
      lines: [{ productId: item.id, quantity: "1" }],
      payments: [{ tender: "cash", amount: "4" }],
    })
  const sale = (await sell(cashier, north.id)).sale
  const other = (await sell(ctx, south.id)).sale
  expect((await listRegisters(supervisor)).map((r) => r.id)).toEqual([north.id])
  expect((await listShifts(supervisor)).total).toBe(1)
  expect((await salesSummary(supervisor)).sales).toBe(1)
  await expect(getSale(supervisor, other.id)).rejects.toMatchObject({ status: 404 })
  const line = (await getSale(cashier, sale.id)).lines[0]!
  await createRule(ctx, { ...rule, docType: "pos_refund" })
  const refund = {
    registerId: north.id,
    tender: "cash" as const,
    restock: true,
    reason: "Faulty",
    lines: [{ lineId: line.id, quantity: "1" }],
  }
  cashier.user.client.asCurrentRequest()
  expect((await refundAction(sale.id, { ...refund, registerId: south.id })).ok).toBe(false)
  const pending = await refundAction(sale.id, refund)
  if (!pending.ok || !pending.pendingReview) throw new Error(JSON.stringify(pending))
  const id = pending.pendingReview
  expect(await inbox(cashier)).toHaveLength(0)
  expect((await inbox(supervisor)).map((r) => r.id)).toEqual([id])
  await expect(
    db.execute(
      sql`insert into approval_decision(org_id,request_id,step,decider_id,approved) values (${ctx.orgId},${id},0,${ctx.user.id},true)`,
    ),
  ).rejects.toMatchObject({ cause: { code: "23514", message: "An assigned reviewer is required" } })
  await decide(supervisor, id, { approved: true })
  expect((await getProduct(ctx, item.id)).onHandMilli).toBe(28000)
  await cashier.assign([])
  expect((await completeReviewAction(id)).ok).toBe(false)
  // A pending screen is not authority to execute after a till reassignment.
  const operator = await staff([assignment(north.id, "Refund operator", "register")])
  operator.user.client.asCurrentRequest()
  expect(await awaitingExecution(operator)).toHaveLength(0) // requester lost access too
  await cashier.assign([assignment(branch, "Cashier")])
  expect((await awaitingExecution(operator)).map((r) => r.id)).toEqual([id])
  await operator.assign([assignment(south.id, "Refund operator", "register")])
  expect(await awaitingExecution(operator)).toHaveLength(0)
  expect((await completeReviewAction(id)).ok).toBe(false)
  await expect(getSale(operator, sale.id)).rejects.toMatchObject({ status: 404 })
  expect((await getSale(ctx, sale.id)).refunds).toHaveLength(0)
  expect((await getProduct(ctx, item.id)).onHandMilli).toBe(28000)
  cashier.user.client.asCurrentRequest()
  expect(await completeReviewAction(id)).toEqual({ ok: true })
  expect((await completeReviewAction(id)).ok).toBe(false)
  const { refunds } = await getSale(ctx, sale.id)
  expect(refunds).toHaveLength(1)
  expect(await entriesFor(ctx.orgId, "pos_sale", sale.id)).toMatchObject([{ amountCents: 400 }])
  expect(await entriesFor(ctx.orgId, "pos_refund", refunds[0]!.id)).toMatchObject([
    { amountCents: -400 },
  ])
  expect((await getProduct(ctx, item.id)).onHandMilli).toBe(29000)
  expect((await salesSummary(supervisor)).netCents).toBe(0)
})

it("enforces the site contract on SQL writes outside the services", async () => {
  const { readFileSync } = await import("node:fs")
  const contract = readFileSync(new URL("../sql/retail-scope.sql", import.meta.url), "utf8")
  const client = await db.$client.reserve()
  try {
    await client.unsafe(contract).simple()
  } finally {
    await client.unsafe("rollback")
    client.release()
  }
})
