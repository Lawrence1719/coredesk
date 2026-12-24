import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRule, decide, ReviewPending } from "@templates/approvals"
import { db } from "@templates/db"
import { member, organization, user } from "@templates/db/schema"
import { changeModules, getFeatures, installedModules, setFeatures } from "@templates/features"

export async function context(pilot) {
  const orgId = randomUUID()
  const person = { id: randomUUID(), name: "Owner", email: "owner@example.test" }
  const now = new Date()
  await db.insert(organization).values({ id: orgId, name: "Pilot", slug: orgId, createdAt: now })
  await db.insert(user).values({ ...person, createdAt: now, updatedAt: now })
  await db
    .insert(member)
    .values({ organizationId: orgId, userId: person.id, role: "owner", createdAt: now })
  const { modules } = await getFeatures(orgId)
  assert.deepEqual(
    Object.keys(modules).filter((k) => modules[k]),
    pilot === "shop" ? ["pos", "inventory"] : [pilot],
  )
  await assert.rejects(
    setFeatures({ orgId, user: person }, { modules: { crm: true } }),
    /not installed/,
  )
  const ctx = { orgId, user: person }
  const initial = { orgId, available: installedModules, before: installedModules }
  await assert.rejects(
    changeModules(ctx, { ...initial, selected: ["crm"] }, "apply"),
    /not installed/,
  )
  await changeModules(ctx, { ...initial, selected: [] }, "apply")
  assert.equal(Object.values((await getFeatures(orgId)).modules).some(Boolean), false)
  await changeModules(ctx, { ...initial, before: [], selected: installedModules }, "apply")
  assert.deepEqual((await getFeatures(orgId)).modules, modules)
  return ctx
}
export async function disconnect() {
  await db.$client.end()
}

export async function review(ctx, docType, post) {
  const reviewer = { id: randomUUID(), name: "Reviewer", email: "review@example.test" }
  const now = new Date()
  await db.insert(user).values({ ...reviewer, createdAt: now, updatedAt: now })
  const [staff] = await db
    .insert(member)
    .values({ organizationId: ctx.orgId, userId: reviewer.id, role: "member", createdAt: now })
    .returning()
  const module = docType === "pos_refund" ? "pos" : "inventory"
  const grants = [
    { kind: "organization", target: ctx.orgId, rights: [module + ".read", module + ".approve"] },
  ]
  await db.$client`insert into retail_profile(member_id,org_id,grants) values(${staff.id},${ctx.orgId},${JSON.stringify(grants)}::jsonb)`
  await createRule(ctx, {
    docType,
    name: "Manager review",
    steps: [{ approverType: "role", approverRole: "assigned" }],
  })
  let id
  await assert.rejects(post(), (e) => {
    if (!(e instanceof ReviewPending)) return false
    id = e.requestId
    return true
  })
  await decide({ orgId: ctx.orgId, user: reviewer }, id, { approved: true })
  return post(id)
}
