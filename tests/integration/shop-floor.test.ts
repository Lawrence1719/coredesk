import "@/lib/retail"
import { readFileSync } from "node:fs"
import { decide, inbox } from "@templates/approvals"
import { db } from "@templates/db"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import {
  addStation,
  cancelWorkOrder,
  changeCard,
  completeWorkOrder,
  createWorkOrder,
  jobCards,
  orderPlan,
  publishRoute,
  refreshRoute,
  releaseWorkOrder,
  requestRelease,
  saveBom,
  saveShopPolicy,
  shopAccess,
  shopSetup,
  updateWorkOrder,
} from "@templates/production"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

async function shop(review = false) {
  const owner = await newOrgOwner("Shopfloor")
  const ctx = { orgId: owner.orgId, user: owner }
  const loc = await createLocation(ctx, { name: "Works" })
  const make = (name: string) =>
    createProduct(ctx, { name, sku: name, unit: "pcs", currency: "USD", cost: "1", price: "3" })
  const part = await make("Blank"),
    item = await make("Bracket")
  await receiveStock(ctx, part.id, { locationId: loc.id, quantity: "20", unitCost: "1" })
  const bom = await saveBom(ctx, item.id, {
    outputQty: "1",
    components: [{ componentId: part.id, quantity: "1" }],
    operations: ["Cut", "Drill"].map((name) => ({ name, minutes: 10, labourRate: "12" })),
  })
  const station = await addStation(ctx, loc.id, "Bench")
  await publishRoute(ctx, bom.id, loc.id, [station, station], 0)
  await saveShopPolicy(ctx, {
    preset: review ? "advanced" : "standard",
    cards: true,
    review,
    version: 0,
  })
  const input = { productId: item.id, quantity: "10", locationId: loc.id }
  const wo = await createWorkOrder(ctx, input)
  return { ctx, owner, wo, input, station, bom }
}

it("pins policy and route; independent review cannot release a changed draft", async () => {
  const { ctx, owner, wo, input, bom, station } = await shop(true)
  const other = await newOrgOwner("Basic")
  expect((await shopSetup({ orgId: other.orgId, user: other })).policy.preset).toBe("basic")
  await expect(requestRelease(ctx, wo.id, 1)).rejects.toThrow(/reviewer/i)
  const reviewer = { orgId: owner.orgId, user: await addMember(owner, "admin") }
  const req = await requestRelease(ctx, wo.id, 1)
  expect((await inbox(reviewer)).map((x) => x.id)).toContain(req)
  await expect(decide(ctx, req, { approved: true })).rejects.toThrow(/own/)
  await decide(reviewer, req, { approved: true })
  await updateWorkOrder(ctx, wo.id, { ...input, quantity: "8" })
  await expect(releaseWorkOrder(ctx, wo.id)).rejects.toThrow(/review/i)
  await publishRoute(ctx, bom.id, input.locationId, [station, station], 1)
  await saveShopPolicy(ctx, { preset: "basic", cards: false, review: false, version: 1 })
  const plan = await orderPlan(ctx, wo.id)
  expect(plan?.routeVersion).toBe(1)
  const retry = await requestRelease(ctx, wo.id, 2)
  await decide(reviewer, retry, { approved: true })
  await releaseWorkOrder(ctx, wo.id)
  expect(await jobCards(ctx)).toHaveLength(2)
  expect(await orderPlan(ctx, (await createWorkOrder(ctx, input)).id)).toBeNull()
})

it("hands off six, not seven; records time once and only posts stock at report", async () => {
  const { ctx, wo, input, owner } = await shop()
  const operator = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  await expect(
    saveShopPolicy(operator, { preset: "basic", cards: false, review: false, version: 1 }),
  ).rejects.toThrow()
  const releases = await Promise.allSettled([
    releaseWorkOrder(ctx, wo.id),
    releaseWorkOrder(ctx, wo.id),
  ])
  expect(releases.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  const cards = await jobCards(ctx)
  expect(cards).toHaveLength(2)
  const [a, b] = cards
  if (!a || !b) throw Error("missing cards")
  expect(await jobCards(operator)).toHaveLength(0)
  for (const card of cards)
    await changeCard(ctx, card.id, 0, { action: "assign", userId: operator.user.id })
  const start = (id: string, rev: number) => changeCard(operator, id, rev, { action: "start" })
  const finish = (id: string, rev: number, quantity: string) =>
    changeCard(operator, id, rev, { action: "report", quantity })
  await expect(start(b.id, 1)).rejects.toThrow()
  await expect(changeCard(ctx, a.id, 1, { action: "start" })).rejects.toThrow()
  await Promise.allSettled([start(a.id, 1), start(a.id, 1)])
  await expect(cancelWorkOrder(ctx, wo.id, "oops")).rejects.toThrow()
  await changeCard(operator, a.id, 2, { action: "pause" })
  await start(a.id, 3)
  await finish(a.id, 4, "6")
  await start(b.id, 1)
  await expect(start(a.id, 5)).rejects.toThrow()
  await expect(finish(b.id, 2, "7")).rejects.toThrow()
  await expect(
    db.execute(sql`update production_card set done=7000 where id=${b.id}`),
  ).rejects.toThrow()
  await finish(b.id, 2, "6")
  const stock = async () =>
    (
      await db.execute(
        sql`select coalesce(sum(quantity_milli),0)::int as n from stock_level where product_id=${input.productId}`,
      )
    )[0]?.n
  expect(await stock()).toBe(0)
  await expect(completeWorkOrder(ctx, wo.id, { quantity: "7" })).rejects.toThrow(/card/)
  await completeWorkOrder(ctx, wo.id, { quantity: "6" })
  expect(await stock()).toBe(6000)
  expect(await db.execute(sql`select * from production_time where card_id=${a.id}`)).toHaveLength(2)
})

it("blocks unreviewed release in SQL and retires review requests when the draft changes", async () => {
  const { ctx, owner, wo, input, station, bom } = await shop(true)
  await db.transaction(async (t) => {
    await t.execute(sql`select set_config('test.work_order',${wo.id},true)`)
    await t.execute(
      sql.raw(readFileSync(new URL("../sql/shop-floor.sql", import.meta.url), "utf8")),
    )
  })
  const reviewer = { orgId: ctx.orgId, user: await addMember(owner, "admin") }
  owner.client.asCurrentRequest()
  expect((await loadWorkflow("production")).flow?.steps.map((s) => s.id)).toEqual(
    expect.arrayContaining(["request-review", "review-release", "dispatch", "handoff"]),
  )
  const first = await requestRelease(ctx, wo.id, 1)
  await decide(reviewer, first, { approved: false, note: "Check dimensions" })
  expect((await orderPlan(ctx, wo.id))?.note).toBe("Check dimensions")
  await expect(releaseWorkOrder(ctx, wo.id)).rejects.toThrow(/review/i)
  const second = await requestRelease(ctx, wo.id, 1)
  await updateWorkOrder(ctx, wo.id, { ...input, notes: "Dimensions verified" })
  await expect(decide(reviewer, second, { approved: true })).rejects.toThrow()
  const third = await requestRelease(ctx, wo.id, 2)
  await publishRoute(ctx, bom.id, input.locationId, [station, station], 1)
  await refreshRoute(ctx, wo.id, 2)
  await expect(decide(reviewer, third, { approved: true })).rejects.toThrow()
  expect(await orderPlan(ctx, wo.id)).toMatchObject({
    routeVersion: 2,
    revision: 3,
    approved: false,
  })
})

it("requires a route at the order site and limits assignments to eligible staff", async () => {
  const { ctx, owner, input, bom, station, wo } = await shop()
  const other = await createLocation(ctx, { name: "Other" })
  const next = await createWorkOrder(ctx, { ...input, locationId: other.id })
  await expect(releaseWorkOrder(ctx, next.id)).rejects.toThrow(/route/)
  await expect(publishRoute(ctx, bom.id, other.id, [station, station], 0)).rejects.toThrow()
  const bench = await addStation(ctx, other.id, "Bench")
  await publishRoute(ctx, bom.id, other.id, [bench, bench], 0)
  await refreshRoute(ctx, next.id, 1)
  await releaseWorkOrder(ctx, next.id)
  await releaseWorkOrder(ctx, wo.id)
  const user = await addMember(owner, "member")
  const operator = { orgId: ctx.orgId, user }
  await changeAccess(ctx, {
    type: "profile",
    id: user.memberId,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  const assign = { action: "assign", userId: user.id } as const
  const a = (await jobCards(ctx, wo.id))[0]!
  const b = (await jobCards(ctx, next.id))[0]!
  await expect(changeCard(ctx, a.id, 0, assign)).rejects.toThrow(/eligible/)
  expect(await orderPlan(operator, wo.id)).toBeNull()
  await changeCard(ctx, b.id, 0, assign)
  expect((await jobCards(operator)).map((c) => c.id)).toEqual([b.id])
  await changeCard(operator, b.id, 1, { action: "start" })
  await expect(changeCard(ctx, b.id, 2, { action: "recover" })).rejects.toThrow()
  await changeAccess(ctx, { type: "profile", id: user.memberId, revision: 1, grants: [] })
  await expect(changeCard(operator, b.id, 2, { action: "report", quantity: "1" })).rejects.toThrow()
  await changeCard(ctx, b.id, 2, { action: "recover" })
  await changeCard(ctx, b.id, 3, { action: "assign", userId: ctx.user.id })
  expect((await jobCards(ctx, next.id))[0]).toMatchObject({ done: 0, started: null, revision: 4 })
  await saveShopPolicy(ctx, { version: 1, cards: false, review: false, preset: "basic" })
  expect(await shopAccess(ctx)).toMatchObject({ cards: false, visible: true })
})

it("requires replacement operations after scrap and closes at ten good units", async () => {
  const { ctx, wo } = await shop()
  await releaseWorkOrder(ctx, wo.id)
  const cards = await jobCards(ctx)
  for (const c of cards) {
    await changeCard(ctx, c.id, 0, { action: "assign", userId: ctx.user.id })
    await changeCard(ctx, c.id, 1, { action: "start" })
    await changeCard(ctx, c.id, 2, { action: "report", quantity: "10" })
  }
  await completeWorkOrder(ctx, wo.id, { quantity: "9", scrap: "1" })
  await expect(completeWorkOrder(ctx, wo.id, { quantity: "1" })).rejects.toThrow(/card/)
  for (const c of cards) {
    await changeCard(ctx, c.id, 3, { action: "start" })
    await changeCard(ctx, c.id, 4, { action: "report", quantity: "1" })
  }
  const { workOrder } = await completeWorkOrder(ctx, wo.id, { quantity: "1" })
  expect(workOrder).toMatchObject({ status: "completed", producedMilli: 10000, scrapMilli: 1000 })
  expect(await jobCards(ctx)).toHaveLength(0)
})
