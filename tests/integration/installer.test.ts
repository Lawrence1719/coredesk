import "@/lib/retail"
import { createRule, ReviewPending } from "@templates/approvals"
import { MODULES } from "@templates/core/modules"
import { db } from "@templates/db"
import { auditLog } from "@templates/db/schema"
import { getFeatures, setFeatures } from "@templates/features"
import { countStock, createLocation, createProduct, listLocations } from "@templates/inventory"
import { closeShift, openShift, saveRegister, updatePosSettings } from "@templates/pos"
import { and, eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { applyModulesAction, reviewModulesAction, setFeaturesAction } from "@/app/actions/features"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("../../apps/starter/node_modules/next/cache.js", () => ({ revalidatePath: vi.fn() }))

async function setup() {
  const user = await newOrgOwner("Module picker")
  user.client.asCurrentRequest()
  const ctx = { orgId: user.orgId, user }
  const request = {
    orgId: user.orgId,
    available: MODULES,
    before: MODULES,
    selected: ["pos", "inventory"],
  }
  const audit = () =>
    db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.orgId, user.orgId), eq(auditLog.action, "modules.changed")))
  return { ctx, request, audit }
}

it("previews without writing, applies only the reviewed organization and retains policy and stock", async () => {
  const other = await newOrgOwner("Other shop")
  const { ctx, request, audit } = await setup()
  const shelf = await createLocation(ctx, { name: "Main" })
  expect(await reviewModulesAction(request)).toEqual({ ok: true, blockers: [] })
  expect(await audit()).toHaveLength(0)
  expect((await getFeatures(ctx.orgId)).modules.hr).toBe(true)
  await setFeatures(ctx, { business: { currency: "PHP" }, approvals: { allowSelfApproval: true } })
  expect(await applyModulesAction(request)).toMatchObject({ ok: true })
  const state = await getFeatures(ctx.orgId)
  expect(MODULES.filter((k) => state.modules[k])).toEqual(["pos", "inventory"])
  expect(state.business.currency).toBe("PHP")
  expect(state.approvals.allowSelfApproval).toBe(true)
  expect((await getFeatures(other.orgId)).modules.hr).toBe(true)
  expect(await audit()).toMatchObject([
    { actorId: ctx.user.id, metadata: { enabled: [], disabled: expect.arrayContaining(["hr"]) } },
  ])
  expect(
    (await applyModulesAction({ ...request, before: request.selected, selected: ["pos"] })).ok,
  ).toBe(true)
  expect((await applyModulesAction({ ...request, before: ["pos"] })).ok).toBe(true)
  expect((await listLocations(ctx))[0]?.id).toBe(shelf.id)
})

it("rejects wrong organizations, unexpected keys, old form bypasses and unauthorized previews and writes", async () => {
  const { ctx, request, audit } = await setup()
  for (const bad of [
    { orgId: "wrong" },
    { available: ["pos"] },
    { selected: ["fake"] },
    { selected: ["pos", "pos"] },
    { selected: "pos" },
  ]) {
    expect((await applyModulesAction({ ...request, ...bad })).ok).toBe(false)
  }
  expect((await setFeaturesAction({ modules: { hr: false } })).ok).toBe(false)
  const viewer = await addMember(ctx.user, "viewer")
  viewer.client.asCurrentRequest()
  expect((await reviewModulesAction(request)).ok).toBe(false)
  expect((await applyModulesAction(request)).ok).toBe(false)
  expect(await audit()).toHaveLength(0)
})

it("serializes two different plans based on the same selection", async () => {
  const { request, audit } = await setup()
  const results = await Promise.all([
    applyModulesAction(request),
    applyModulesAction({ ...request, selected: ["inventory"] }),
  ])
  expect(results.filter((r) => r.ok)).toHaveLength(1)
  expect(await audit()).toHaveLength(1)
})

it("rechecks open shifts after preview, blocks linked stock shutdown and permits a retry", async () => {
  const { ctx, request, audit } = await setup()
  const location = await createLocation(ctx, { name: "Front" })
  const till = await saveRegister(ctx, null, { name: "Counter", locationId: location.id })
  const counter = { ...request, selected: ["pos"] }
  expect(await reviewModulesAction(counter)).toEqual({ ok: true, blockers: [] })
  const shift = await openShift(ctx, till.id, { openingFloat: "0" })
  for (const selected of [["pos"], ["inventory"]]) {
    expect(await reviewModulesAction({ ...request, selected })).toMatchObject({
      ok: true,
      blockers: [expect.stringMatching(/shift/i)],
    })
    expect((await applyModulesAction({ ...request, selected })).ok).toBe(false)
  }
  expect(await audit()).toHaveLength(0)
  await closeShift(ctx, shift.id, { countedCash: "0" })
  expect((await applyModulesAction(counter)).ok).toBe(true)
})

it("does not strand a till that requires Staff clock-in", async () => {
  const { ctx, request } = await setup()
  await updatePosSettings(ctx, {
    receiptPrefix: "POS",
    currency: "PHP",
    timeZone: "Asia/Manila",
    requireClockIn: true,
  })
  expect(await reviewModulesAction(request)).toMatchObject({
    ok: true,
    blockers: [expect.stringMatching(/clock-in/)],
  })
  expect((await applyModulesAction(request)).ok).toBe(false)
  expect((await applyModulesAction({ ...request, selected: [...request.selected, "hr"] })).ok).toBe(
    true,
  )
})

it("flags an open stock correction only when its module would be removed", async () => {
  const { ctx, request, audit } = await setup()
  const loc = await createLocation(ctx, { name: "Shelf" })
  const item = await createProduct(ctx, {
    name: "Beans",
    sku: "BEAN",
    currency: "PHP",
    unit: "kg",
    cost: "100",
  })
  await createRule(ctx, {
    docType: "stock_variance",
    name: "Review differences",
    steps: [{ approverType: "role", approverRole: "admin" }],
  })
  await expect(
    countStock(ctx, item.id, { locationId: loc.id, counted: "2" }),
  ).rejects.toBeInstanceOf(ReviewPending)
  const off = { ...request, selected: ["pos"] }
  expect(await reviewModulesAction(off)).toMatchObject({
    ok: true,
    blockers: [expect.stringMatching(/stock count/)],
  })
  expect((await applyModulesAction(off)).ok).toBe(false)
  expect(await audit()).toHaveLength(0)
  expect(await reviewModulesAction({ ...request, selected: ["inventory"] })).toEqual({
    ok: true,
    blockers: [],
  })
})
