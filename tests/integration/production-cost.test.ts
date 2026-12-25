import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { decide, inbox } from "@templates/approvals"
import { db } from "@templates/db"
import { setFeatures } from "@templates/features"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import {
  addStation,
  changeCard,
  completeWorkOrder,
  createWorkOrder,
  jobCards,
  productionAttendance,
  productionReport,
  publishRoute,
  releaseWorkOrder,
  requestEffort,
  saveBom,
  saveShopPolicy,
} from "@templates/production"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

async function setup(
  labourRate = "12",
  costing: "materials" | "full" | "materials_labour" = "materials_labour",
) {
  const owner = await newOrgOwner("Cost workshop")
  const ctx = { orgId: owner.orgId, user: owner }
  const site = await createLocation(ctx, { name: "Factory" })
  const make = (name: string) =>
    createProduct(ctx, { name, sku: name, unit: "pcs", currency: "USD", cost: "4", price: "12" })
  const part = await make("Blank"),
    item = await make("Bracket")
  await receiveStock(ctx, part.id, { locationId: site.id, quantity: "10", unitCost: "4" })
  const bom = await saveBom(ctx, item.id, {
    outputQty: "1",
    components: [{ componentId: part.id, quantity: "1" }],
    operations: [{ name: "Cut", minutes: 10, labourRate }],
  })
  const station = await addStation(ctx, site.id, "Saw")
  await publishRoute(ctx, bom.id, site.id, [station], 0)
  await saveShopPolicy(ctx, { preset: "standard", version: 0, cards: true, review: false })
  const { id } = await createWorkOrder(ctx, {
    locationId: site.id,
    productId: item.id,
    quantity: "2",
  })
  await setFeatures(ctx, { production: { costing, overheadPercent: 15 } })
  await releaseWorkOrder(ctx, id)
  const worker = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  const reviewer = { orgId: ctx.orgId, user: await addMember(owner, "admin") }
  const card = (await jobCards(ctx, id))[0]!
  await changeCard(ctx, card.id, 0, { action: "assign", userId: worker.user.id })
  const work = async (rev: number) => {
    await changeCard(worker, card.id, rev, { action: "start" })
    await changeCard(worker, card.id, rev + 1, { action: "report", quantity: "1" })
  }
  const report = async () => (await productionReport(ctx, { order: id }))[0]!
  return { ctx, owner, site, item, part, id, worker, reviewer, work, report, card }
}
it("freezes the estimate and reconciles actuals without exposing financial or HR data", async () => {
  const { ctx, worker, id, site, part, work, report, reviewer } = await setup()
  await db.transaction(async (t) => {
    await t.execute(sql`select set_config('test.order',${id},true)`)
    await t.execute(
      sql.raw(readFileSync(new URL("../sql/production-cost.sql", import.meta.url), "utf8")),
    )
  })
  await db.execute(sql`update product set cost_cents=500 where id=${part.id}`)
  await work(1)
  await completeWorkOrder(ctx, id, { quantity: "1", labourMinutes: 15 })
  expect((await report()).cost).toMatchObject({
    estimate: 1200,
    scaled: 600,
    volume: -600,
    total: 800,
    variance: 200,
    accepted: 800,
    wip: 0,
    difference: 0,
  })
  expect((await productionReport(worker, { order: id }))[0]?.cost).toBeNull()
  await expect(productionAttendance(worker, id)).rejects.toThrow()
  expect(await productionReport(ctx, { currency: "EUR" })).toHaveLength(0)
  expect(await productionReport(ctx, { from: "2099-01-01" })).toHaveLength(0)
  expect(await productionReport(ctx, { site: site.id, product: randomUUID() })).toHaveLength(0)
  const other = await createLocation(ctx, { name: "Other" })
  await changeAccess(ctx, {
    type: "profile",
    id: reviewer.user.memberId,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  expect(await productionReport(reviewer, { order: id })).toHaveLength(0)
  await expect(productionAttendance(reviewer, id)).rejects.toThrow()
})
it("uses an independent time decision instead of the standard, invalidates stale work and compares only linked attendance", async () => {
  const { ctx, owner, worker, reviewer, id, work, report, card } = await setup()
  await work(1)
  expect((await productionAttendance(ctx, id))[0]?.coveredSeconds).toBeNull()
  await db.execute(
    sql`insert into employee(org_id,user_id,name,start_date) values(${ctx.orgId},${worker.user.id},'Operator',current_date-2)`,
  )
  await db.execute(
    sql`insert into time_entry(org_id,employee_id,clock_in,clock_out,source) select org_id,id,now()-interval '1 hour',now(),'manual' from employee where org_id=${ctx.orgId}`,
  )
  const attendance = await productionAttendance(ctx, id)
  expect(attendance[0]?.coveredSeconds).toBe(attendance[0]?.activeSeconds)
  const request = () => report().then((r) => requestEffort(ctx, id, r.effort!.version))
  const first = await request()
  expect((await productionReport(reviewer, { order: id }))[0]?.effort?.segments).toHaveLength(1)
  expect((await productionReport(worker, { order: id }))[0]?.effort?.segments).toBeNull()
  await expect(completeWorkOrder(ctx, id, { quantity: "1" })).rejects.toThrow(/review/i)
  await db.transaction(async (t) => {
    await t.execute(sql`select set_config('test.review',${first},true)`)
    await t.execute(sql`do $$ begin
   insert into approval_decision(org_id,request_id,step,decider_id,approved)
   select org_id,id,0,requester_id,true from approval_request where id=current_setting('test.review')::uuid;
   raise exception 'requester approved own time';
   exception when check_violation then null; end $$`)
  })
  await expect(decide(ctx, first, { approved: true })).rejects.toThrow()
  await changeCard(worker, card.id, 3, { action: "start" })
  await expect(decide(reviewer, first, { approved: true })).rejects.toThrow()
  await changeCard(worker, card.id, 4, { action: "report", quantity: "1" })
  const req = await request()
  expect((await inbox(reviewer)).some((r) => r.id === req)).toBe(true)
  await decide(reviewer, req, { approved: true })
  expect((await report()).effort?.status).toBe("approved")
  await expect(completeWorkOrder(ctx, id, { quantity: "2", labourMinutes: 20 })).rejects.toThrow(
    /approved/i,
  )
  await expect(completeWorkOrder(ctx, id, { quantity: "1" })).rejects.toThrow(/approved/i)
  const input = { quantity: "2", idempotencyKey: randomUUID() }
  await completeWorkOrder(ctx, id, input)
  await completeWorkOrder(ctx, id, input)
  expect((await report()).cost).toMatchObject({
    materials: 800,
    labour: 0,
    total: 800,
    accepted: 800,
    difference: 0,
  })
  expect(await db.execute(sql`select id from time_entry where org_id=${ctx.orgId}`)).toHaveLength(1)
  expect(await db.execute(sql`select id from payroll_run where org_id=${ctx.orgId}`)).toHaveLength(
    0,
  )
  const [posted] = await productionAttendance(ctx, id)
  expect(posted?.approvedSeconds).toBe(posted?.activeSeconds)
  expect(posted?.approvedCoveredSeconds).toBe(posted?.coveredSeconds)
  await setFeatures(ctx, { modules: { hr: false } })
  await expect(productionAttendance(ctx, id)).rejects.toThrow()
  owner.client.asCurrentRequest()
  expect(
    (await loadWorkflow("production")).flow?.steps.find((s) => s.id === "performance")?.href,
  ).toBe("/production/performance")
})

it("prices only newly approved seconds on each handoff, including paused segments", async () => {
  const { ctx, worker, reviewer, card, id, work, report } = await setup("3600")
  await changeCard(worker, card.id, 1, { action: "start" })
  await db.execute(sql`select pg_sleep(0.08)`)
  await changeCard(worker, card.id, 2, { action: "pause" })
  for (const revision of [3, 5]) {
    await work(revision)
    const e = (await report()).effort!
    expect(e.qty).toBe(1000)
    await decide(reviewer, await requestEffort(ctx, id, e.version), { approved: true })
    await expect(
      completeWorkOrder(ctx, id, { quantity: "1", expectedEffort: null }),
    ).rejects.toThrow(/changed/)
    await completeWorkOrder(ctx, id, { quantity: "1", expectedEffort: e.version })
  }
  const [time] = await db.execute<{
    cost: number
  }>(sql`select (round(sum(extract(epoch from stopped-started)*100) filter(where n<=2))+
 round(sum(extract(epoch from stopped-started)*100) filter(where n>2)))::float8 cost from
 (select *,row_number() over(order by stopped,id) n from production_time where card_id=${card.id}) s`)
  expect(time!.cost).toBeGreaterThan(0)
  expect((await report()).cost).toMatchObject({ labour: time!.cost, difference: 0 })
})

it.each([
  ["materials", 800, 0, 0],
  ["full", 1380, 200, 90],
] as const)(
  "uses the %s policy for release and fallback output",
  async (costing, estimate, labour, overhead) => {
    const { work, report, id, ctx } = await setup("12", costing)
    await work(1)
    await completeWorkOrder(ctx, id, { quantity: "1" })
    const row = await report()
    expect(row.cost).toMatchObject({ estimate, labour, overhead, variance: 0, difference: 0 })
    expect(row.efficiency).toBeGreaterThan(0)
    await work(3)
    expect((await report()).effort).toBeNull()
  },
)
