import "@/lib/retail"
import { db } from "@templates/db"
import { connectedApp, integrationOrder, user } from "@templates/db/schema"
import { isOrgOwner } from "@templates/features"
import { createOrder, OrderError, type OrderInput, orderInputSchema } from "@templates/orders"
import { and, eq, isNull, sql } from "drizzle-orm"
import { authenticate, response } from "@/lib/integrations/api"
import { available, IntegrationError, logChange } from "@/lib/integrations/registry"

async function readOrder(req: Request) {
  const reader = req.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let size = 0,
    body = ""
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 131072) {
      await reader.cancel()
      return
    }
    body += decoder.decode(value, { stream: true })
  }
  const raw = JSON.parse(body + decoder.decode())
  if (orderInputSchema.safeParse(raw).success) return raw as OrderInput
}

export async function POST(req: Request) {
  const app = await authenticate(req, "store")
  if (!app?.createdBy) return response({ error: "Invalid store key." }, 401)
  const externalId = req.headers.get("idempotency-key")
  if (!externalId || !/^[\w.:-]{1,100}$/.test(externalId))
    return response({ error: "Supply an Idempotency-Key for the store order." }, 400)
  const [actor] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, app.createdBy))
  const unavailable = () => response({ error: "Store access is disabled." }, 403)
  if (!actor) return unavailable()
  const ctx = { orgId: app.orgId, user: actor }
  if (!(await isOrgOwner(ctx)) || !(await available(app.orgId)).orders) return unavailable()
  const existing = async () => {
    const [row] = await db
      .select({ id: integrationOrder.orderId })
      .from(integrationOrder)
      .where(and(eq(integrationOrder.appId, app.id), eq(integrationOrder.externalId, externalId)))
    return row
  }
  const prior = await existing()
  if (prior) return response({ orderId: prior.id, replayed: true })
  if ((await db.execute(sql`select 1 where business_paused(${app.orgId})`)).length)
    return response({ error: "Business paused for maintenance. Retry with the same key." }, 503)
  const order = await readOrder(req).catch(() => undefined)
  if (!order)
    return response({ error: "Invalid order. Check the customer, dates, currency and lines." }, 400)
  try {
    const result = await createOrder(ctx, order, async (tx, id) => {
      if (!(await isOrgOwner(ctx, tx)) || !(await available(app.orgId, tx)).orders)
        throw new IntegrationError()
      const [active] = await tx
        .update(connectedApp)
        .set({ lastUsedAt: sql`now()` })
        .where(and(eq(connectedApp.id, app.id), isNull(connectedApp.revokedAt)))
        .returning({ id: connectedApp.id })
      if (!active) throw new IntegrationError()
      await tx.insert(integrationOrder).values({ appId: app.id, orderId: id, externalId })
      await logChange(
        tx,
        ctx,
        app.id,
        "order_received",
        `Store order ${externalId} received as draft ${id}`,
      )
    })
    return response({ orderId: result.id, replayed: false }, 201)
  } catch (error) {
    if (error instanceof IntegrationError) return unavailable()
    if (error instanceof OrderError)
      return response({ error: "Check order details and linked records." }, 400)
    const concurrent = await existing()
    if (concurrent) return response({ orderId: concurrent.id, replayed: true })
    return response({ error: "Order unavailable. Retry with the same key." }, 503)
  }
}
