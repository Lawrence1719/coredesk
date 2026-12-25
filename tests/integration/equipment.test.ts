import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { db } from "@templates/db"
import { createLocation, createProduct } from "@templates/inventory"
import {
  addStation,
  changeCard,
  createWorkOrder,
  type EquipmentCommand,
  equipmentBoard,
  jobCards,
  manageEquipment,
  productionReport,
  publishRoute,
  releaseWorkOrder,
  saveBom,
  saveShopPolicy,
  shopAccess,
} from "@templates/production"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

const at = (offset: number) =>
  new Date((Math.floor(Date.now() / 60000) + offset) * 60000).toISOString()
async function setup(two = false) {
  const owner = await newOrgOwner("Equipment workshop")
  const ctx = { orgId: owner.orgId, user: owner }
  const site = await createLocation(ctx, { name: "Factory" })
  const make = (name: string) =>
    createProduct(ctx, { name, sku: name, unit: "pcs", currency: "USD", cost: "4", price: "12" })
  const part = await make("Blank"),
    item = await make("Bracket")
  const bom = await saveBom(ctx, item.id, {
    outputQty: "1",
    components: [{ componentId: part.id, quantity: "1" }],
    operations: (two ? ["Cut", "Drill"] : ["Cut"]).map((name) => ({
      name,
      minutes: 10,
      labourRate: "12",
    })),
  })
  const station = await addStation(ctx, site.id, "Fabrication")
  await publishRoute(ctx, bom.id, site.id, two ? [station, station] : [station], 0)
  await saveShopPolicy(ctx, {
    preset: "standard",
    version: 0,
    cards: true,
    review: false,
    equipment: true,
  })
  const run = (v: EquipmentCommand) => manageEquipment(ctx, v)
  const machine = await run({ action: "machine", station, name: "Cutter 1", setup: 5 })
  const shift = (a: number, b: number) =>
    run({ action: "shift", machine, start: at(a), end: at(b) })
  const order = async () => {
    const { id } = await createWorkOrder(ctx, {
      locationId: site.id,
      productId: item.id,
      quantity: "3",
      dueOn: "2025-01-01",
    })
    await releaseWorkOrder(ctx, id)
    return id
  }
  const id = await order()
  const board = () => equipmentBoard(ctx)
  return { owner, ctx, id, run, shift, order, board, machine, station, site }
}
it("fits shifts after predecessors, reserves once, and refuses a stale competing plan", async () => {
  const { board, order, run, shift, ctx, id, machine } = await setup(true)
  await shift(10, 30)
  await shift(40, 100)
  await expect(shift(15, 35)).rejects.toThrow()
  const other = await order()
  const rows = (await board()).cards
  const a = rows.find((r) => r.orderId === id && r.step === 1)!,
    b = rows.find((r) => r.orderId === other && r.step === 1)!
  expect(a.proposal?.slots).toHaveLength(2)
  expect(a.proposal?.minutes).toBe(35)
  expect(a.proposal?.late).toBe(true)
  expect(rows.find((r) => r.step === 2)?.proposal).toBeNull()
  const race = await Promise.allSettled([a, b].map((r) => run({ action: "book", ...r.proposal! })))
  expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  const booked = (await board()).cards.find((r) => r.booking)!
  const next = (await board()).cards.find((r) => r.orderId === booked.orderId && r.step === 2)!
  expect(next.proposal?.slots[0]?.start).toBe(booked.booking?.slots.at(-1)?.end)
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('test.machine',${machine},true),set_config('test.actor',${ctx.user.id},true)`,
    )
    await tx.execute(
      sql.raw(readFileSync(new URL("../sql/equipment.sql", import.meta.url), "utf8")),
    )
  })
  await run({ action: "book", ...next.proposal! })
  await run({ action: "release", booking: booked.booking!.id, reason: "Change priority" })
  expect((await board()).cards.filter((r) => r.booking)).toHaveLength(0)
})
it("stops an active timer at breakdown; clearing never resumes work or restores a booking", async () => {
  const { owner, ctx, board, run, machine, shift } = await setup()
  const worker = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  const [card] = await jobCards(ctx)
  if (!card) throw Error("Missing card")
  await changeCard(ctx, card.id, 0, { action: "assign", userId: worker.user.id })
  await expect(changeCard(worker, card.id, 1, { action: "start" })).rejects.toThrow()
  await shift(-5, 120)
  await run({ action: "book", ...(await board()).cards[0]!.proposal! })
  await changeCard(worker, card.id, 1, { action: "start" })
  const problem = {
    action: "breakdown",
    machine,
    reason: "Drive belt broken",
    key: randomUUID(),
  } as const
  await expect(manageEquipment(worker, problem)).rejects.toThrow()
  const ticket = await run(problem)
  expect(await run(problem)).toBe(ticket)
  expect((await jobCards(worker))[0]).toMatchObject({ started: null, done: 0 })
  const [stopped] = await productionReport(worker)
  expect(stopped?.utilization).toBeGreaterThan(0)
  expect(stopped?.utilization).toBeLessThanOrEqual(100)
  expect(stopped?.cost).toBeNull()
  expect((await board()).cards[0]).toMatchObject({
    booking: null,
    proposal: null,
    interrupted: true,
  })
  await run({ action: "clear", ticket, reason: "Belt replaced and test run completed" })
  await expect(changeCard(worker, card.id, 2, { action: "start" })).rejects.toThrow()
  expect((await board()).cards[0]!.proposal).not.toBeNull()
  await run({ action: "book", ...(await board()).cards[0]!.proposal! })
  await changeCard(worker, card.id, 2, { action: "start" })
  await changeCard(worker, card.id, 3, { action: "report", quantity: "3" })
  expect((await board()).cards).toHaveLength(0)
})
it("blocks planned service, keeps one ticket per due date and preserves existing orders", async () => {
  const { ctx, owner, board, run, shift, machine } = await setup()
  await shift(5, 120)
  const service = {
    action: "service",
    machine,
    start: at(15),
    end: at(35),
    reason: "Replace filter",
  } as const
  expect(await run(service)).toBe(await run(service))
  const plan = (await board()).cards[0]!.proposal!
  expect(plan.slots).toHaveLength(2)
  expect(new Date(plan.slots[1]!.start).toISOString()).toBe(service.end)
  expect(
    (await loadWorkflow("production")).flow?.steps.find((s) => s.id === "schedule")?.href,
  ).toBe("/production/schedule")
  const worker = { orgId: ctx.orgId, user: await addMember(owner, "member") }
  await expect(equipmentBoard(worker)).rejects.toThrow()
  expect(
    (await loadWorkflow("production")).flow?.steps.find((s) => s.id === "schedule")?.href,
  ).toBeNull()
  await saveShopPolicy(ctx, { version: 1, preset: "basic", review: false, cards: false })
  expect(await shopAccess(ctx)).toMatchObject({ equipment: false, showEquipment: true })
  expect((await board()).cards).toHaveLength(1)
})

it("compares finishes only at the routed station and respects site restrictions", async () => {
  const { ctx, owner, run, board, shift, station, site, machine } = await setup()
  const other = await createLocation(ctx, { name: "Annex" })
  const elsewhere = await addStation(ctx, other.id, "Fabrication")
  const wrong = await addStation(ctx, site.id, "Packaging")
  await shift(10, 120)
  for (const s of [wrong, elsewhere]) {
    const id = await run({ action: "machine", station: s, name: "Other " + s, setup: 0 })
    await run({ action: "shift", machine: id, start: at(1), end: at(80) })
  }
  const original = (await board()).cards[0]!.proposal!
  expect(original.machine).toBe(machine)
  const fast = await run({ action: "machine", station, name: "Cutter 2", setup: 1 })
  await run({ action: "shift", machine: fast, start: at(11), end: at(100) })
  expect((await board()).cards[0]?.proposal?.machine).toBe(fast)
  await expect(run({ action: "book", ...original })).rejects.toThrow("Capacity changed")
  const user = await addMember(owner, "admin")
  await changeAccess(ctx, {
    type: "profile",
    id: user.memberId,
    revision: 0,
    grants: [{ kind: "location", target: other.id, rights: JOBS["Stock clerk"]! }],
  })
  const scoped = { orgId: ctx.orgId, user }
  expect((await equipmentBoard(scoped)).machines.map((m) => m.site)).toEqual(["Annex"])
  await expect(
    manageEquipment(scoped, {
      action: "breakdown",
      machine,
      key: randomUUID(),
      reason: "Not my site",
    }),
  ).rejects.toThrow()
})

it("withdraws downstream reservations on downtime, preserving unrelated orders and stock", async () => {
  const { board, ctx, id, order, run, shift, machine } = await setup(true)
  await shift(10, 250)
  const other = await order()
  for (const [wo, step] of [
    [id, 1],
    [id, 2],
    [other, 1],
  ] as const) {
    const p = (await board()).cards.find((c) => c.orderId === wo && c.step === step)!.proposal!
    await run({ action: "book", ...p })
  }
  const svc = {
    action: "service",
    machine,
    start: at(15),
    end: at(20),
    reason: "Calibrate",
  } as const
  const ticket = await run(svc)
  await expect(run({ ...svc, reason: "Different request" })).rejects.toThrow()
  await expect(run({ action: "clear", ticket, reason: "Too soon" })).rejects.toThrow()
  const rows = (await board()).cards
  expect(rows.filter((c) => c.interrupted).map((c) => c.orderId)).toEqual([id, id])
  expect(rows.filter((c) => c.booking).map((c) => c.orderId)).toEqual([other])
  expect(
    await db.execute(sql`select id from stock_movement where org_id=${ctx.orgId}`),
  ).toHaveLength(0)
})
