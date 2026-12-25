import "@/lib/retail"
import { readFileSync } from "node:fs"
import { MODULE_PAGES, MODULES } from "@templates/core/modules"
import { db } from "@templates/db"
import { aiUsage, task } from "@templates/db/schema"
import { getFeatures, setFeatures } from "@templates/features"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import { eq } from "drizzle-orm"
import { afterEach, expect, it, vi } from "vitest"
import { askAction } from "@/app/actions/ai"
import { answer, runBriefs } from "@/lib/ai/service"
import { access, aiPanel, configure } from "@/lib/ai/settings"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
it("protects AI grants, reservations and one daily attempt in PostgreSQL", async () => {
  const c = await db.$client.reserve()
  try {
    await c
      .unsafe(readFileSync(new URL("../sql/coredesk-ai.sql", import.meta.url), "utf8"))
      .simple()
  } finally {
    await c`rollback`
    c.release()
  }
})
const question = { mode: "ask", question: "Private question", range: "7d", module: "all" }
async function fixture(kind = "openai", options = {}) {
  const user = await newOrgOwner()
  const orgId = user.orgId
  const ctx = { user, orgId }
  await setFeatures(ctx, { modules: Object.fromEntries(MODULES.map((k) => [k, true])) })
  const desk = {
    ...ctx,
    features: await getFeatures(orgId),
    allowed: Object.values(MODULE_PAGES).map((p) => p.href),
  }
  vi.stubEnv(
    "COREDESK_AI_PROVIDERS",
    JSON.stringify([
      { orgId, id: "work", model: "test-model", kind, cents: 3, apiKey: "never-expose-this" },
    ]),
  )
  const provider = (await aiPanel(ctx)).providers[0]!.ref
  const input = {
    revision: null,
    enabled: true,
    provider,
    modules: ["tasks"],
    roles: ["owner"],
    requestLimit: 10,
    budgetCents: 100,
    schedule: "off",
    ...options,
  }
  await configure(ctx, input)
  const revision = (await access(desk))!.revision
  const fetch = vi.fn(async (_url: string, _options: RequestInit) =>
    Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: "Private reply" }] }],
      content: [{ type: "text", text: "Private reply" }],
      usage: { input_tokens: 8, output_tokens: 3 },
    }),
  )
  vi.stubGlobal("fetch", fetch)
  return { desk, fetch, input: { ...input, revision }, request: { ...question, revision } }
}
it("checks business, role, pages and module grants, without leaking credentials or conversation history", async () => {
  const { desk, request, input, fetch } = await fixture()
  const other = await newOrgOwner()
  expect((await aiPanel({ ...other, user: other })).providers).toEqual([])
  const staff = await addMember(desk.user, "admin")
  await expect(configure({ ...desk, user: staff }, input)).rejects.toThrow("owner")
  expect(await access({ ...desk, user: staff })).toBeNull()
  expect(await access({ ...desk, allowed: [] })).toBeNull()
  await expect(answer(desk, { ...request, module: "pos" })).rejects.toThrow()
  desk.user.client.asCurrentRequest()
  expect((await askAction(other.orgId, request)).ok).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
  const result = await answer(desk, { ...request, mode: "draft" })
  expect(result.text).toBe("Private reply")
  expect(result.sources.every((s) => s.href === "/tasks")).toBe(true)
  expect(await db.select().from(task).where(eq(task.orgId, desk.orgId))).toHaveLength(0)
  const body = JSON.parse(String(fetch.mock.calls[0]![1].body))
  expect(body.store).toBe(false)
  expect(body.input).toContain(question.question)
  expect(body.input).not.toContain(desk.user.email)
  const panel = await aiPanel(desk)
  expect(panel.history[0]).toMatchObject({ tokens: 11, cents: 3, status: "done" })
  expect(JSON.stringify(panel)).not.toMatch(/Private question|Private reply|never-expose/)
  await configure(desk, { ...input, enabled: false })
  await expect(answer(desk, request)).rejects.toThrow()
  await expect(configure(desk, input)).rejects.toThrow("changed")
  expect(fetch).toHaveBeenCalledTimes(1)
})
it("uses all enabled modules with a second provider and rejects stale source selection", async () => {
  const { desk, request, fetch } = await fixture("anthropic", { modules: MODULES })
  const result = await answer(desk, { ...request, mode: "insights" })
  expect(new Set(result.sources.map((s) => s.module))).toEqual(new Set(MODULES))
  expect(fetch.mock.calls[0]![0]).toBe("https://api.anthropic.com/v1/messages")
  await setFeatures(desk, { modules: { tasks: false } })
  await expect(
    answer({ ...desk, features: await getFeatures(desk.orgId) }, { ...request, module: "tasks" }),
  ).rejects.toThrow()
})
it("serializes concurrent calls, counts failed attempts and hides provider errors", async () => {
  const { desk, request, fetch } = await fixture("openai", { requestLimit: 1 })
  fetch.mockImplementation(async () => new Response("never-expose-this", { status: 429 }))
  const results = await Promise.allSettled([answer(desk, request), answer(desk, request)])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(
    results.every((r) => r.status === "rejected" && !String(r.reason).includes("never-expose")),
  ).toBe(true)
  expect((await db.select().from(aiUsage).where(eq(aiUsage.orgId, desk.orgId)))[0]?.status).toBe(
    "failed",
  )
})
it("skips quiet stock and deduplicates concurrent scheduled briefs", async () => {
  const { desk, input, fetch } = await fixture("openai", {
    modules: ["inventory"],
    schedule: "stock",
  })
  await runBriefs()
  expect(fetch).not.toHaveBeenCalled()
  await configure(desk, { ...input, schedule: "daily" })
  await Promise.all([runBriefs(), runBriefs()])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect((await aiPanel(desk)).brief?.text).toBe("Private reply")
})

it("applies live site restrictions to questions and rejects revoked access before sending", async () => {
  const { desk, request, fetch } = await fixture("openai", {
    modules: ["inventory"],
    roles: ["owner", "member"],
  })
  const staff = await addMember(desk.user, "member")
  const item = await createProduct(desk, {
    name: "Private product",
    sku: "AI-LOCAL",
    currency: "USD",
    price: "4",
    cost: "2",
    unit: "bottle",
    reorderPoint: "3",
  })
  const north = await createLocation(desk, { name: "North" })
  const south = await createLocation(desk, { name: "South" })
  await receiveStock(desk, item.id, { locationId: north.id, quantity: "2" })
  await receiveStock(desk, item.id, { locationId: south.id, quantity: "20" })
  await changeAccess(desk, {
    type: "profile",
    id: staff.memberId,
    revision: 0,
    grants: [{ kind: "location", target: north.id, rights: JOBS["Stock clerk"]! }],
  })
  staff.client.asCurrentRequest()
  const result = await askAction(desk.orgId, request)
  if (!result.ok) throw new Error(result.error)
  expect(result.data.sources.find((s) => s.label === "Low-stock products")?.value).toBe(1)
  expect(String(fetch.mock.calls[0]![1].body)).not.toMatch(/Private product|South|AI-LOCAL/)
  await changeAccess(desk, { type: "profile", id: staff.memberId, revision: 1, grants: [] })
  staff.client.asCurrentRequest()
  expect((await askAction(desk.orgId, request)).ok).toBe(false)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it("does not switch providers or change the allowance without renewed owner consent", async () => {
  const { desk, request, fetch } = await fixture()
  vi.stubEnv(
    "COREDESK_AI_PROVIDERS",
    JSON.stringify([
      {
        orgId: desk.orgId,
        id: "work",
        model: "other",
        kind: "anthropic",
        cents: 50,
        apiKey: "never-expose-this",
      },
    ]),
  )
  expect(await access(desk)).toBeNull()
  await expect(answer(desk, request)).rejects.toThrow("changed")
  expect(fetch).not.toHaveBeenCalled()
})
it("runs a stock alert only for Inventory and hides it after the source is turned off", async () => {
  const { desk, fetch } = await fixture("openai", {
    modules: ["inventory", "tasks"],
    schedule: "stock",
  })
  await createProduct(desk, {
    name: "Private product",
    sku: "AI-ZERO",
    currency: "USD",
    price: "4",
    cost: "2",
    unit: "bottle",
    reorderPoint: "3",
  })
  await runBriefs()
  expect(fetch).toHaveBeenCalledTimes(1)
  const body = String(fetch.mock.calls[0]![1].body)
  expect(body).toContain("Out-of-stock products")
  expect(body).not.toMatch(/My overdue tasks|Private product/)
  expect((await aiPanel(desk)).brief).not.toBeNull()
  await setFeatures(desk, { modules: { inventory: false } })
  expect((await aiPanel(desk)).brief).toBeNull()
})
