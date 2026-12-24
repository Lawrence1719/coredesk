import "@/lib/retail"
import { existsSync } from "node:fs"
import { planModules } from "@templates/core/modules"
import { FEATURE_DEFAULTS, setFeatures } from "@templates/features"
import { createLocation } from "@templates/inventory"
import { saveRegister } from "@templates/pos"
import { expect, it } from "vitest"
import { nav } from "@/config/nav"
import { workflows } from "@/config/workflows"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadWorkflow } from "@/lib/workflow-map"
import { addMember, newOrgOwner } from "../setup/client"

it.each([true, false])("validates workflow paths and branch targets (reviews %s)", (enabled) => {
  const pages = nav.flatMap((g) => g.items.map((i) => i.href))
  const maps = workflows({ ...FEATURE_DEFAULTS, approvals: { enabled, allowSelfApproval: false } })
  expect(new Set(maps.map((m) => m.id)).size).toBe(maps.length)
  for (const map of maps) {
    if (map.next) expect(maps.some((other) => other.id === map.next?.id)).toBe(true)
    const ids = map.steps.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThan(1)
    for (const source of map.sources) expect(pages).toContain(source)
    for (const step of map.steps) {
      expect(step.lane && step.stage && step.title).toBeTruthy()
      if (step.href) {
        expect(pages).toContain(step.href)
        expect(
          existsSync(
            new URL("../../apps/starter/src/app/(app)" + step.href + "/page.tsx", import.meta.url),
          ),
        ).toBe(true)
      }
      if (!enabled) expect(step.href).not.toBe("/approvals")
    }
    for (const branch of map.branches) {
      expect(ids).toContain(branch.from)
      if (branch.to) expect(ids).toContain(branch.to)
    }
  }
})

it("keeps partial setups and role highlighting independent from screen access", async () => {
  const owner = await newOrgOwner("Studio")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, { modules: planModules(["hr", "expenses"]).modules })
  const user = await addMember(owner, "member")
  const view = await loadWorkflow("leave", "Leave approver")
  expect(view.options.map((o) => o.id).sort()).toEqual(["expenses", "leave"])
  expect(view.flow?.steps.find((s) => s.id === "review")).toMatchObject({
    highlight: true,
    href: null,
  })
  expect(view.flow?.steps[0]?.href).toBe("/hr/me")
  expect(JSON.stringify(view)).not.toContain("/hr/leave")
  const invalid = await loadWorkflow("refund", "__proto__")
  expect(invalid.focus).toBe("all")
  expect(invalid.flow?.id).not.toBe("refund")
  owner.client.asCurrentRequest()
  expect((await loadWorkflow("leave", "mine")).flow?.steps[1]?.href).toBe("/hr/leave")
  await setFeatures(ctx, { approvals: { enabled: false } })
  expect((await loadWorkflow("expenses")).flow?.steps.map((s) => s.id)).not.toContain("review")
  expect((await loadWorkflow("leave")).flow?.steps.map((s) => s.id)).toContain("review")
  await setFeatures(ctx, { modules: planModules(["tasks"]).modules })
  user.client.asCurrentRequest()
  expect((await loadWorkflow("expenses")).flow).toBeNull()
})

it("distinguishes request, conditional decision and completion for scoped retail jobs", async () => {
  const owner = await newOrgOwner("Shop")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, { modules: planModules(["pos", "inventory"]).modules })
  const location = await createLocation(ctx, { name: "Outlet" })
  await saveRegister(ctx, null, { name: "Counter", locationId: location.id })
  const staff = await addMember(owner, "member")
  let revision = 0
  async function assign(...jobs: string[]) {
    await changeAccess(ctx, {
      type: "profile",
      id: staff.memberId,
      revision: revision++,
      grants: jobs.map((job) => ({
        kind: "organization",
        target: owner.orgId,
        rights: JOBS[job]!,
      })),
    })
    staff.client.asCurrentRequest()
    return loadWorkflow("refund", "mine")
  }
  const cashier = await assign("Cashier")
  expect(cashier.flow?.steps.map((s) => s.href)).toEqual(["/pos/sales", null, "/approvals"])
  expect(cashier.options.map((o) => o.id)).not.toContain("count")
  await setFeatures(ctx, { approvals: { enabled: false } })
  const direct = await loadWorkflow("refund", "mine")
  expect(direct.flow?.steps.map((s) => s.href)).toEqual([null, "/pos/sales"])
  await setFeatures(ctx, { approvals: { enabled: true } })
  const reviewer = await assign("Shift supervisor")
  expect(reviewer.flow?.steps.map((s) => s.href)).toEqual([null, "/approvals", null])
  expect(reviewer.flow?.steps.some((s) => s.highlight)).toBe(false)
  const both = await assign("Refund operator", "Stock clerk")
  expect(both.options.map((o) => o.id)).toContain("count")
  expect(both.flow?.steps.map((s) => s.highlight)).toEqual([false, false, true])
  expect((await loadWorkflow("count", "mine")).flow?.steps.map((s) => s.highlight)).toEqual([
    true,
    false,
    false,
  ])
  const none = await assign()
  expect(none.options).toEqual([])
  expect(none.flow).toBeNull()
})

it("only connects guides available to this viewer and follows the won-deal setting", async () => {
  const owner = await newOrgOwner("Sales")
  const ctx = { orgId: owner.orgId, user: owner }
  await setFeatures(ctx, {
    modules: planModules(["crm"]).modules,
    automation: { wonDealCreatesOrder: true },
  })
  expect((await loadWorkflow("deals")).flow?.next).toBeNull()
  await setFeatures(ctx, { modules: planModules(["crm", "orders"]).modules })
  expect((await loadWorkflow("deals")).flow?.next?.id).toBe("orders")
  expect((await loadWorkflow("orders")).flow?.next).toBeNull()
  await setFeatures(ctx, { automation: { wonDealCreatesOrder: false } })
  expect((await loadWorkflow("deals")).flow?.next).toBeNull()
})
