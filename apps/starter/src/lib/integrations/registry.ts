import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { db, type Transaction } from "@templates/db"
import {
  auditLog,
  businessEvent,
  connectedApp,
  integrationDelivery,
  integrationOrder,
  salesOrder,
} from "@templates/db/schema"
import { EVENT_TYPES } from "@templates/events/definitions"
import { getFeatures, isOrgOwner } from "@templates/features"
import { and, desc, eq, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import { eventModules, fixedScopes, kinds } from "./catalog"
import { destinations } from "./config"

export type Actor = { orgId: string; user: { id: string; name: string; email: string } }
export class IntegrationError extends Error {}
export async function assertOwner(ctx: Actor, tx?: Transaction) {
  if (!(await isOrgOwner(ctx, tx)))
    throw new IntegrationError("Only the business owner can manage integrations.")
}
export async function available(orgId: string, tx?: Transaction) {
  const { modules } = await getFeatures(orgId, tx)
  const scopes = EVENT_TYPES.filter((e) => {
    const key = eventModules[e]
    return key && modules[key]
  })
  return {
    scopes,
    orders: modules.orders,
    bookings: modules.bookings,
    crm: modules.crm,
    invoicing: modules.invoicing,
  }
}

export async function settings(ctx: Actor) {
  await assertOwner(ctx)
  const a = connectedApp,
    d = integrationDelivery
  const where = eq(a.orgId, ctx.orgId)
  const [access, apps, activity, orders] = await Promise.all([
    available(ctx.orgId),
    db
      .select({
        id: a.id,
        name: a.name,
        kind: a.kind,
        scopes: a.scopes,
        target: a.target,
        createdAt: a.createdAt,
        revokedAt: a.revokedAt,
        lastUsedAt: a.lastUsedAt,
      })
      .from(a)
      .where(where)
      .orderBy(desc(a.createdAt)),
    db
      .select({
        id: d.id,
        name: a.name,
        type: businessEvent.type,
        at: businessEvent.occurredAt,
        status: d.status,
        attempts: d.attempts,
        result: d.result,
        revoked: a.revokedAt,
        next: d.nextAt,
      })
      .from(d)
      .innerJoin(a, eq(a.id, d.appId))
      .innerJoin(
        businessEvent,
        and(eq(businessEvent.id, d.eventId), eq(businessEvent.orgId, a.orgId)),
      )
      .where(and(where, sql`${a.kind} <> 'api'`))
      .orderBy(desc(d.id))
      .limit(100),
    db
      .select({
        name: a.name,
        externalId: integrationOrder.externalId,
        id: integrationOrder.orderId,
        at: integrationOrder.createdAt,
        exists: sql<boolean>`${salesOrder.id} is not null`,
      })
      .from(integrationOrder)
      .innerJoin(a, eq(a.id, integrationOrder.appId))
      .leftJoin(
        salesOrder,
        and(eq(salesOrder.id, integrationOrder.orderId), eq(salesOrder.orgId, a.orgId)),
      )
      .where(where)
      .orderBy(desc(integrationOrder.createdAt))
      .limit(50),
  ])
  return {
    orgId: ctx.orgId,
    access,
    apps,
    activity,
    orders,
    targets: destinations(ctx.orgId).map(({ id, kind }) => ({ id, kind })),
  }
}
export type Settings = Awaited<ReturnType<typeof settings>>

const input = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(kinds),
  scopes: z.array(z.string()).max(40),
  target: z.string().max(64).nullish(),
})
export const digest = (value: string) => createHash("sha256").update(value).digest("hex")
export async function logChange(
  tx: Transaction,
  ctx: Actor,
  id: string,
  action: string,
  summary: string,
) {
  await tx.insert(auditLog).values({
    orgId: ctx.orgId,
    actorId: ctx.user.id,
    actorName: ctx.user.name,
    actorEmail: ctx.user.email,
    action: "integration." + action,
    summary,
    targetType: "connected_app",
    targetId: id,
  })
}
export async function connect(ctx: Actor, values: unknown) {
  const parsed = input.safeParse(values)
  if (!parsed.success) throw new IntegrationError("Check the app name and connection settings.")
  const { name, kind, target } = parsed.data
  const fixed = fixedScopes[kind]
  const scopes = fixed ? [fixed] : [...new Set(parsed.data.scopes)]
  return db.transaction(async (tx) => {
    await assertOwner(ctx, tx)
    const access = await available(ctx.orgId, tx)
    const enabled: Set<string> = new Set(access.scopes)
    if (
      (kind === "store" && !access.orders) ||
      (kind === "calendar" && !access.bookings) ||
      (kind === "contacts" && !access.crm) ||
      (kind === "stripe" && !access.invoicing)
    )
      throw new IntegrationError("Enable the corresponding business module first.")
    if (!fixed && (!scopes.length || scopes.some((s) => !enabled.has(s))))
      throw new IntegrationError("Select events from enabled modules.")
    const key =
      kind === "api" || kind === "store" ? "cd_" + randomBytes(32).toString("base64url") : null
    if (!key && !destinations(ctx.orgId).some((t) => t.kind === kind && t.id === target))
      throw new IntegrationError("Choose an approved destination for this business.")
    const [app] = await tx
      .insert(connectedApp)
      .values({
        orgId: ctx.orgId,
        name,
        kind,
        scopes,
        target: key ? null : target,
        keyHash: key ? digest(key) : null,
        createdBy: ctx.user.id,
      })
      .onConflictDoNothing()
      .returning({ id: connectedApp.id })
    if (!app) throw new IntegrationError("An active app already uses that name.")
    await logChange(
      tx,
      ctx,
      app.id,
      "connected",
      `Connected ${name} (${kind}): ${scopes.join(", ")}`,
    )
    return { id: app.id, key }
  })
}
export async function revoke(ctx: Actor, id: string) {
  return db.transaction(async (tx) => {
    await assertOwner(ctx, tx)
    const [app] = await tx
      .update(connectedApp)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(connectedApp.orgId, ctx.orgId),
          eq(connectedApp.id, id),
          isNull(connectedApp.revokedAt),
        ),
      )
      .returning({ name: connectedApp.name })
    if (!app) throw new IntegrationError("This connection is no longer active.")
    await logChange(tx, ctx, id, "revoked", "Revoked " + app.name)
  })
}
