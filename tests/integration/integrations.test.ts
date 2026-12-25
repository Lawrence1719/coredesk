import { createHmac, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import {
  auditLog,
  booking,
  bookingResource,
  bookingService,
  connectedApp,
  salesOrder,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { setFeatures } from "@templates/features"
import { eq } from "drizzle-orm"
import { afterEach, expect, it, vi } from "vitest"
import { connectAction } from "@/app/actions/integrations"
import { GET } from "@/app/api/integrations/events/route"
import { POST } from "@/app/api/integrations/orders/route"
import { dispatchIntegrations, retry } from "@/lib/integrations/delivery"
import { preview, publish } from "@/lib/integrations/providers"
import { connect, revoke, settings } from "@/lib/integrations/registry"
import { addMember, newOrgOwner } from "../setup/client"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
it("guards integration scope and revocation in PostgreSQL", async () => {
  const c = await db.$client.reserve()
  try {
    await c
      .unsafe(readFileSync(new URL("../sql/integrations.sql", import.meta.url), "utf8"))
      .simple()
  } finally {
    await c`rollback`
    c.release()
  }
})

async function setup() {
  const user = await newOrgOwner()
  return { orgId: user.orgId, user }
}
const grant = { name: "Reports", kind: "api", scopes: ["sale.completed"] }
const sale = (orgId: string) =>
  emit(db, {
    orgId,
    type: "sale.completed",
    payload: { saleId: randomUUID(), customerId: randomUUID(), totalCents: 1300, currency: "PHP" },
  })
const read = (key: string | null, n = 0) =>
  GET(
    new Request("https://example.test/api/integrations/events?after=" + n, {
      headers: { authorization: "Bearer " + key },
    }),
  )

it("limits issuance to owners and checks the active business again on submission", async () => {
  const ctx = await setup()
  const staff = await addMember(ctx.user, "admin")
  await expect(connect({ ...ctx, user: staff }, grant)).rejects.toThrow("owner")
  await expect(settings({ ...ctx, user: staff })).rejects.toThrow("owner")
  ctx.user.client.asCurrentRequest()
  expect((await connectAction(randomUUID(), grant)).ok).toBe(false)
  await expect(connect(ctx, { ...grant, scopes: ["approval.requested"] })).rejects.toThrow(
    "enabled",
  )
  await expect(
    connect(ctx, { ...grant, kind: "webhook", target: "https://example.test" }),
  ).rejects.toThrow("approved")
})

it("issues one-time scoped keys, masks secrets, paginates and stops on disable or revoke", async () => {
  const ctx = await setup(),
    other = await setup()
  await sale(ctx.orgId)
  const app = await connect(ctx, grant)
  await expect(connect(ctx, grant)).rejects.toThrow("already")
  expect(app.key).toBeTruthy()
  await sale(other.orgId)
  await emit(db, {
    orgId: ctx.orgId,
    type: "stock.low",
    payload: { productId: randomUUID(), onHand: 2, reorderPoint: 4 },
  })
  const first = await sale(ctx.orgId)
  const feed = await (await read(app.key)).json()
  expect(feed.events).toHaveLength(1)
  expect(feed.events[0]).toMatchObject({ id: first, data: { totalCents: 1300, currency: "PHP" } })
  expect(JSON.stringify(feed)).not.toContain("customerId")
  expect((await (await read(app.key, feed.after)).json()).events).toEqual([])
  expect((await settings(other)).apps).toEqual([])
  const [row] = await db.select().from(connectedApp).where(eq(connectedApp.id, app.id))
  expect(row?.keyHash).not.toEqual(app.key)
  const result = JSON.stringify([
    await settings(ctx),
    await db.select().from(auditLog).where(eq(auditLog.orgId, ctx.orgId)),
  ])
  expect(result).not.toContain(app.key)
  expect(result).not.toContain(row?.keyHash)
  await expect(revoke(other, app.id)).rejects.toThrow("active")
  await setFeatures(ctx, { modules: { pos: false } })
  expect((await read(app.key)).status).toBe(403)
  await revoke(ctx, app.id)
  expect((await read(app.key)).status).toBe(401)
})

it("claims once across workers, signs exact bytes and retries only the failed destination", async () => {
  const ctx = await setup()
  const secret = "x".repeat(40)
  const target = {
    orgId: ctx.orgId,
    kind: "webhook",
    id: "Shop",
    secret,
    url: "https://receiver.example.test/hooks/private",
  }
  vi.stubEnv("COREDESK_INTEGRATIONS", JSON.stringify([target, { ...target, id: "OK" }]))
  const app = await connect(ctx, { ...grant, kind: "webhook", target: "Shop" })
  await connect(ctx, { ...grant, kind: "webhook", target: "OK", name: "second" })
  const event = await sale(ctx.orgId)
  const post = vi
    .fn(async (_url: string, _opts: RequestInit) => new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response("never print credentials", { status: 503 }))
  vi.stubGlobal("fetch", post)
  await Promise.all([dispatchIntegrations(ctx.orgId), dispatchIntegrations(ctx.orgId)])
  expect(post).toHaveBeenCalledTimes(2)
  const request = post.mock.calls[0]?.[1]
  const h = new Headers(request?.headers)
  expect(h.get("Idempotency-Key")).toBe(event)
  expect(h.get("X-CoreDesk-Signature")).toBe(
    "sha256=" +
      createHmac("sha256", secret)
        .update(h.get("X-CoreDesk-Timestamp") + "." + request?.body)
        .digest("hex"),
  )
  const list = await settings(ctx)
  expect(JSON.stringify(list)).not.toMatch(/private|never print|xxxxx/)
  const failed = list.activity.find((r) => r.status === "failed")
  if (!failed) throw new Error("missing failed attempt")
  expect(await retry(ctx, failed.id, failed.attempts)).toBe(true)
  await expect(retry(ctx, failed.id, failed.attempts)).rejects.toThrow("changed")
  expect(post).toHaveBeenCalledTimes(3)
  await sale(ctx.orgId)
  await revoke(ctx, app.id)
  await dispatchIntegrations(ctx.orgId)
  expect(post).toHaveBeenCalledTimes(4)
})
it("downloads only safe Stripe fields, sends alerts, and never exposes configured secrets", async () => {
  const ctx = await setup()
  vi.stubEnv("RESEND_API_KEY", "test-only")
  vi.stubEnv(
    "COREDESK_INTEGRATIONS",
    JSON.stringify([
      { orgId: ctx.orgId, id: "Billing", kind: "stripe", key: "rk_test_private" },
      {
        orgId: ctx.orgId,
        id: "Team",
        kind: "slack",
        url: "https://hooks.slack.com/services/private",
      },
      { orgId: ctx.orgId, id: "Mail", kind: "email", to: "alerts@example.test" },
    ]),
  )
  const stripe = await connect(ctx, {
    kind: "stripe",
    name: "Accounting",
    target: "Billing",
    scopes: [],
  })
  await connect(ctx, { ...grant, kind: "slack", target: "Team" })
  await connect(ctx, { ...grant, kind: "email", target: "Mail", name: "Mail" })
  const post = vi
    .fn(async () => new Response(null, { status: 204 }))
    .mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: "pi_id",
            amount: 1000,
            currency: "php",
            status: "succeeded",
            livemode: false,
            client_secret: "private",
          },
        ],
      }),
    )
  vi.stubGlobal("fetch", post)
  const results = await preview(ctx, stripe.id, "")
  expect(results[0]?.title).toBe("pi_id")
  expect(JSON.stringify([results, await settings(ctx)])).not.toMatch(/private|alerts@/)
  await sale(ctx.orgId)
  expect(await dispatchIntegrations(ctx.orgId)).toEqual({ done: 2, failed: 0 })
})
it("exports only a chosen local contact and upcoming booking, preventing duplicate Google sends", async () => {
  const ctx = await setup(),
    other = await setup()
  const auth = { orgId: ctx.orgId, clientId: "test", clientSecret: "test", refreshToken: "test" }
  vi.stubEnv(
    "COREDESK_INTEGRATIONS",
    JSON.stringify([
      { ...auth, kind: "contacts", id: "Directory" },
      { ...auth, kind: "calendar", calendarId: "primary", id: "Team" },
    ]),
  )
  const app = await connect(ctx, {
    kind: "contacts",
    name: "Clients",
    target: "Directory",
    scopes: [],
  })
  const calendar = await connect(ctx, {
    kind: "calendar",
    name: "Schedule",
    target: "Team",
    scopes: [],
  })
  const person = { kind: "person" as const, name: "Buyer", status: "active" as const }
  const customer = await createCustomer(ctx, person),
    foreign = await createCustomer(other, person)
  const [resource] = await db
    .insert(bookingResource)
    .values({ orgId: ctx.orgId, name: "Seat" })
    .returning()
  const [service] = await db
    .insert(bookingService)
    .values({ orgId: ctx.orgId, name: "Cut", durationMinutes: 30 })
    .returning()
  if (!resource || !service) throw new Error("missing service")
  const start = Date.now() + 86400000
  const [visit] = await db
    .insert(booking)
    .values({
      orgId: ctx.orgId,
      serviceId: service.id,
      resourceId: resource.id,
      customerName: "Private customer",
      startsAt: new Date(start),
      endsAt: new Date(start + 1800000),
      blockedUntil: new Date(start + 1800000),
      manageToken: randomUUID(),
    })
    .returning()
  if (!visit) throw new Error("missing booking")
  const post = vi.fn(async (_url: string, _opts: RequestInit) =>
    Response.json({ access_token: "example" }),
  )
  vi.stubGlobal("fetch", post)
  const selection = await preview(ctx, app.id, "Buy")
  expect(selection).toHaveLength(1)
  const revision = selection[0]?.revision ?? ""
  await expect(publish(ctx, app.id, customer.id, "wrong")).rejects.toThrow("record changed")
  await expect(publish(ctx, app.id, foreign.id, revision)).rejects.toThrow("existing customer")
  await publish(ctx, app.id, customer.id, revision)
  await expect(publish(ctx, app.id, customer.id, revision)).rejects.toThrow("Already attempted")
  await publish(
    ctx,
    calendar.id,
    visit.id,
    (await preview(ctx, calendar.id, "Cut"))[0]?.revision ?? "",
  )
  expect(post.mock.calls.filter(([url]) => url.includes("createContact"))).toHaveLength(1)
  expect(JSON.stringify(post.mock.calls)).not.toContain("Private customer")
  expect((await preview(ctx, calendar.id, "Cut"))[0]?.state).toBe("sent")
})
it("imports a store draft once under concurrent retries and refuses foreign customers and event keys", async () => {
  const ctx = await setup(),
    other = await setup()
  const app = await connect(ctx, { name: "Store", kind: "store", scopes: [] })
  const contact = { kind: "company" as const, name: "Company", status: "active" as const }
  const c = await createCustomer(ctx, contact),
    foreign = await createCustomer(other, contact)
  const request = (customerId: string, key = app.key) =>
    POST(
      new Request("https://example.test/api/integrations/orders", {
        method: "POST",
        headers: { authorization: "Bearer " + key, "Idempotency-Key": "shop-123" },
        body: JSON.stringify({
          customerId,
          currency: "PHP",
          orderDate: "2026-12-26",
          lines: [{ description: "Item", quantity: "1", unitPrice: "4.50" }],
        }),
      }),
    )
  expect((await request(foreign.id)).status).toBe(400)
  expect((await request(c.id, (await connect(ctx, grant)).key)).status).toBe(401)
  expect((await read(app.key)).status).toBe(401)
  const responses = await Promise.all([request(c.id), request(c.id)])
  expect(responses.map((r) => r.status).sort()).toEqual([200, 201])
  const rows = await db.select().from(salesOrder).where(eq(salesOrder.orgId, ctx.orgId))
  expect(rows).toHaveLength(1)
  expect(rows[0]?.status).toBe("draft")
  await revoke(ctx, app.id)
  expect((await request(c.id)).status).toBe(401)
})

it("keeps cursor pages disjoint, including simultaneous event writers", async () => {
  const ctx = await setup()
  const app = await connect(ctx, grant)
  const ids = await Promise.all(Array.from({ length: 52 }, () => sale(ctx.orgId)))
  const first = await (await read(app.key)).json()
  const rest = await (await read(app.key, first.after)).json()
  expect(first.hasMore).toBe(true)
  expect(first.events).toHaveLength(50)
  expect(rest.hasMore).toBe(false)
  expect(rest.events).toHaveLength(2)
  expect([...first.events, ...rest.events].map((row) => row.id).sort()).toEqual(ids.sort())
  expect((await read(app.key, -1)).status).toBe(400)
})

it("stops queued outbound work when its source is disabled and denies cross-business retries", async () => {
  const ctx = await setup(),
    other = await setup()
  const target = {
    orgId: ctx.orgId,
    kind: "webhook",
    id: "Finance",
    secret: "x".repeat(40),
    url: "https://receiver.example.test/invoice",
  }
  vi.stubEnv("COREDESK_INTEGRATIONS", JSON.stringify([target]))
  const values = { ...grant, kind: "webhook", target: "Finance" }
  await expect(connect(other, values)).rejects.toThrow("approved")
  await connect(ctx, values)
  await sale(ctx.orgId)
  await setFeatures(ctx, { modules: { pos: false } })
  const post = vi.fn()
  vi.stubGlobal("fetch", post)
  expect(await dispatchIntegrations(ctx.orgId)).toEqual({ done: 0, failed: 1 })
  const [row] = (await settings(ctx)).activity
  if (!row) throw new Error("Expected a blocked delivery")
  expect(row.result).toBe("Source disabled")
  expect(row.next).toBeNull()
  await expect(retry(other, row.id, row.attempts)).rejects.toThrow("changed")
  expect(post).not.toHaveBeenCalled()
})
