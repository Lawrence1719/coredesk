// Resume real service operations in the isolated database prepared by rehearse-production.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { db } from "@templates/db"
import {
  changeCard,
  closeWorkOrder,
  completeWorkOrder,
  jobCards,
  orderPlan,
  productionReport,
  qualityRegister,
  recordQuality,
} from "@templates/production"

const target = new URL(process.env.DATABASE_URL)
assert.equal(target.hostname, "127.0.0.1")
assert.ok(["/legacy_test", "/restored_test"].includes(target.pathname))
const sql = db.$client
async function actor(name, role) {
  const users = await sql`select o.id as org_id,u.id,u.name,u.email from organization o
 join member m on m.organization_id=o.id join "user" u on u.id=m.user_id
 where o.name=${name} and m.role=${role}`
  assert.equal(users.length, 1)
  return { orgId: users[0].org_id, user: users[0] }
}

async function resume(name) {
  const owner = await actor(name, "owner")
  const [order] =
    await sql`select id,status from work_order where org_id=${owner.orgId} and status<>'draft'`
  const { id } = order
  const statement = async () => (await productionReport(owner, { order: id }))[0].cost
  let expectedReceipts = 1
  if (name === "Pilot-legacy") {
    assert.equal(order.status, "released")
    assert.equal(await orderPlan(owner, id), null)
    const input = { quantity: "2", idempotencyKey: randomUUID() }
    await completeWorkOrder(owner, id, input)
    await completeWorkOrder(owner, id, input)
    assert.equal((await statement()).estimate, null)
  } else if (name === "Pilot-basic") {
    const [original] =
      await sql`select idempotency_key from work_order_completion where work_order_id=${id}`
    const retry = await completeWorkOrder(owner, id, {
      quantity: "2",
      idempotencyKey: original.idempotency_key,
    })
    assert.equal(retry.replay, true)
  } else if (name === "Pilot-standard") {
    const operator = await actor(name, "member")
    const [card] = await jobCards(operator, id)
    assert.equal(card.done, 1000)
    await changeCard(operator, card.id, card.revision, { action: "start" })
    await changeCard(operator, card.id, card.revision + 1, { action: "report", quantity: "1" })
    await completeWorkOrder(owner, id, { quantity: "1", idempotencyKey: randomUUID() })
    expectedReceipts = 2
  } else if (name === "Pilot-advanced") {
    const inspector = await actor(name, "admin")
    const [hold] = await qualityRegister(inspector, id)
    assert.equal(hold.kind, "hold")
    assert.equal(hold.available, 2000)
    assert.equal((await statement()).wip, 1200)
    const pass = {
      action: "pass",
      sourceId: hold.id,
      revision: hold.revision,
      key: randomUUID(),
      quantity: "2",
      minutes: 0,
      note: "Checked edges",
    }
    await recordQuality(inspector, pass)
    const accepted = (await qualityRegister(owner, id)).find((row) => row.kind === "pass")
    const receipt = {
      ...pass,
      action: "receive",
      sourceId: accepted.id,
      revision: accepted.revision,
      key: randomUUID(),
      note: "",
    }
    await recordQuality(owner, receipt)
    await recordQuality(owner, receipt)
    await closeWorkOrder(owner, id)
  }
  const [result] =
    await sql`select status,produced_milli::int as produced,held_milli::int as held from work_order where id=${id}`
  assert.equal(result.status, "completed")
  assert.equal(result.produced, 2000)
  assert.equal(result.held, 0)
  const stock =
    await sql`select p.sku,s.quantity_milli::int as qty from stock_level s join product p on p.id=s.product_id where s.org_id=${owner.orgId} order by p.sku`
  assert.deepEqual(
    stock.map((r) => [r.sku, r.qty]),
    [
      ["FIN", 2000],
      ["RAW", 2000],
    ],
  )
  const movements =
    await sql`select m.id from stock_movement m join product p on p.id=m.product_id where m.org_id=${owner.orgId} and p.sku='FIN' and m.kind='receive'`
  const events =
    await sql`select id from business_event where org_id=${owner.orgId} and type='work_order.completed' and ref_id=${id}`
  assert.equal(movements.length, expectedReceipts)
  assert.equal(events.length, expectedReceipts)
  const cost = await statement()
  assert.deepEqual([cost.total, cost.accepted, cost.wip, cost.difference], [1200, 1200, 0, 0])
  console.log(name + ": verified stock, costs, receipts and events")
}

try {
  if (target.pathname === "/legacy_test") await resume("Pilot-legacy")
  else for (const name of ["Pilot-basic", "Pilot-standard", "Pilot-advanced"]) await resume(name)
} finally {
  await sql.end()
}
