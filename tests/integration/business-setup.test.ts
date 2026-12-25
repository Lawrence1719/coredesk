import { MODULES, planModules } from "@templates/core/modules"
import { getFeatures, setFeatures } from "@templates/features"
import { listLocations, listProducts, setLocationStatus } from "@templates/inventory"
import { getPosSettings, listRegisters, updatePosSettings } from "@templates/pos"
import { expect, it, vi } from "vitest"
import { saveSetupAction } from "@/app/actions/business-setup"
import { businessSetup } from "@/lib/business-setup"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("../../apps/starter/node_modules/next/cache.js", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))

const defaults = { currency: "PHP", timeZone: "Asia/Manila" }
async function setup(...keys: string[]) {
  const user = await newOrgOwner("Setup")
  const ctx = { orgId: user.orgId, user }
  user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: planModules(keys).modules })
  const read = () => businessSetup(ctx)
  const save = async (step: string, values: Record<string, string> = {}) => {
    const { version, currency } = await read()
    return saveSetupAction({
      orgId: ctx.orgId,
      step,
      version,
      values: step === "item" || step === "product" ? { currency, ...values } : values,
    })
  }
  return { ctx, read, save }
}
it("walks a shop through real records, resumes, and reopens an archived location", async () => {
  const { ctx, read, save } = await setup("inventory", "pos")
  expect((await read()).steps.map((s) => s.id)).toEqual([
    "business",
    "location",
    "product",
    "register",
    "team",
  ])
  expect((await save("business", defaults)).ok).toBe(true)
  expect((await save("location", { name: "Counter" })).ok).toBe(true)
  const [loc] = await listLocations(ctx)
  expect((await read()).steps.find((s) => !s.complete)?.id).toBe("product")
  expect((await save("product", { name: "Beans", unit: "bag", price: "100", cost: "50" })).ok).toBe(
    true,
  )
  expect((await listProducts(ctx)).rows[0]).toMatchObject({
    currency: "PHP",
    sku: "SKU-000001",
    onHandMilli: 0,
  })
  expect((await save("register", { name: "Main", locationId: loc!.id })).ok).toBe(true)
  expect((await listRegisters(ctx))[0]?.locationId).toBe(loc!.id)
  expect((await getPosSettings(ctx)).currency).toBe("PHP")
  expect((await save("team")).ok).toBe(true)
  expect((await read()).steps.every((s) => s.complete)).toBe(true)
  await setFeatures(ctx, { modules: { pos: false } })
  await setLocationStatus(ctx, loc!.id, "archived")
  expect((await read()).steps.find((s) => !s.complete)?.id).toBe("location")
})
it("keeps a POS-only till independent and does not overwrite an existing currency", async () => {
  const { ctx, read, save } = await setup("pos")
  await updatePosSettings(ctx, { currency: "EUR", timeZone: "Europe/Paris", receiptPrefix: "E" })
  expect((await save("business", defaults)).ok).toBe(true)
  expect((await read()).steps.map((s) => s.id)).toEqual(["business", "register", "item", "team"])
  expect((await save("register", { name: "Main" })).ok).toBe(true)
  expect(
    (await save("item", { name: "Repair", unit: "hour", price: "12", kind: "service" })).ok,
  ).toBe(true)
  expect((await read()).steps.find((s) => s.id === "item")?.complete).toBe(true)
  expect((await read()).steps.find((s) => s.id === "item")?.record).toContain("SKU-000001")
  expect((await getPosSettings(ctx)).currency).toBe("EUR")
  expect(await listLocations(ctx)).toHaveLength(0)
})
it("offers steps for all modules and preserves confirmations when the plan changes", async () => {
  const { ctx, read, save } = await setup(...MODULES)
  const steps = (await read()).steps
  for (const k of MODULES) expect(steps.some((s) => s.module === k)).toBe(true)
  expect((await save("bookings")).ok).toBe(true)
  await setFeatures(ctx, { modules: planModules(["inventory"]).modules })
  expect((await read()).steps.map((s) => s.id)).toEqual(["business", "location", "product", "team"])
  expect((await save("bookings")).ok).toBe(false)
  await setFeatures(ctx, { modules: { bookings: true } })
  expect((await read()).steps.find((s) => s.id === "bookings")?.complete).toBe(true)
  await expect(setFeatures(ctx, { setup: { reviewed: ["team"] } })).rejects.toThrow()
})
it("rejects stale, disabled, forged, wrong-organization and non-owner submissions", async () => {
  const { ctx, read, save } = await setup("inventory")
  const input = {
    orgId: ctx.orgId,
    version: (await read()).version,
    step: "business",
    values: defaults,
  }
  expect((await saveSetupAction({ ...input, orgId: "other" })).ok).toBe(false)
  expect((await save("business", { ...defaults, timeZone: "Unknown/Place" })).ok).toBe(false)
  expect((await save("register", { name: "Forbidden" })).ok).toBe(false)
  expect((await save("constructor")).ok).toBe(false)
  await setFeatures(ctx, { modules: { inventory: false } })
  expect((await saveSetupAction(input)).ok).toBe(false)
  expect((await read()).steps).toHaveLength(0)
  await setFeatures(ctx, { modules: { inventory: true } })
  const admin = await addMember(ctx.user, "admin")
  admin.client.asCurrentRequest()
  expect((await saveSetupAction(input)).ok).toBe(false)
  await expect(businessSetup({ orgId: ctx.orgId, user: admin })).rejects.toThrow(/owner/i)
  expect((await getFeatures(ctx.orgId)).business.currency).toBe("USD")
})

it("does not silently reprice an open form, and revisits team access after a module change", async () => {
  const { ctx, read, save } = await setup("pos")
  const prior = await read()
  await updatePosSettings(ctx, { currency: "PHP", timeZone: "Asia/Manila", receiptPrefix: "R" })
  expect(
    await saveSetupAction({
      orgId: ctx.orgId,
      step: "item",
      version: prior.version,
      values: { currency: prior.currency, name: "Tea", unit: "bag", sku: "T", price: "11" },
    }),
  ).toMatchObject({ ok: false, error: expect.stringMatching(/currency/i) })
  expect((await read()).steps.find((s) => s.id === "item")?.complete).toBe(false)
  expect(
    (await save("item", { name: "Tea", unit: "bag", sku: "T", price: "11", kind: "good" })).ok,
  ).toBe(true)
  expect((await save("team")).ok).toBe(true)
  await setFeatures(ctx, { modules: { inventory: true } })
  const steps = (await read()).steps
  expect(steps.find((s) => s.id === "team")?.complete).toBe(false)
  expect(steps.find((s) => s.id === "product")?.links).toContainEqual(
    expect.objectContaining({ href: "/pos/setup" }),
  )
})

it("isolates progress and live records between two businesses and serializes owner edits", async () => {
  const first = await setup("inventory", "bookings")
  expect((await first.save("location", { name: "Private" })).ok).toBe(true)
  const { version } = await first.read()
  const input = { version, orgId: first.ctx.orgId, step: "business" }
  const results = await Promise.all(
    [defaults, { currency: "EUR", timeZone: "Europe/Paris" }].map((values) =>
      saveSetupAction({ ...input, values }),
    ),
  )
  expect(results.filter((r) => r.ok)).toHaveLength(1)
  expect((await first.save("bookings")).ok).toBe(true)
  const second = await setup("inventory", "bookings")
  expect((await second.read()).steps.some((s) => s.complete)).toBe(false)
  expect((await second.read()).locations).toHaveLength(0)
  expect((await saveSetupAction({ ...input, values: defaults })).ok).toBe(false)
})
