import "server-only"
import { db } from "@templates/db"
import {
  connectedApp as a,
  booking as b,
  customer as c,
  bookingService as s,
  integrationExport as x,
} from "@templates/db/schema"
import { and, asc, desc, eq, gte, ilike, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import { destinations } from "./config"
import { type Actor, assertOwner, available, digest, IntegrationError, logChange } from "./registry"

async function provider(ctx: Actor, id: string) {
  await assertOwner(ctx)
  const [app] = await db
    .select()
    .from(a)
    .where(and(eq(a.orgId, ctx.orgId), eq(a.id, id), isNull(a.revokedAt)))
  const target = destinations(ctx.orgId).find((t) => t.kind === app?.kind && t.id === app.target)
  if (!app || !target) throw new IntegrationError("Connection unavailable. Check its setup.")
  const access = await available(ctx.orgId)
  if (
    (target.kind === "calendar" && access.bookings) ||
    (target.kind === "contacts" && access.crm) ||
    (target.kind === "stripe" && access.invoicing)
  )
    return target
  throw new IntegrationError("Enable the source module to use this connection.")
}

const options = { redirect: "error", cache: "no-store" } as const
const payments = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      amount: z.number(),
      currency: z.string(),
      status: z.string(),
      livemode: z.boolean(),
    }),
  ),
})
function revision(...fields: unknown[]) {
  return digest(JSON.stringify(fields))
}
export type Preview = {
  revision?: string
  id: string
  title: string
  detail: string
  state?: string | null
}

export async function preview(ctx: Actor, id: string, search: string): Promise<Preview[]> {
  const target = await provider(ctx, id)
  if (target.kind === "stripe") {
    const res = await fetch("https://api.stripe.com/v1/payment_intents?limit=20", {
      ...options,
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + target.key },
    })
    if (!res.ok)
      throw new IntegrationError("Stripe could not read payments. Check the restricted key.")
    const { data } = payments.parse(await res.json())
    await db.transaction(async (tx) => {
      await assertOwner(ctx, tx)
      await tx
        .update(a)
        .set({ lastUsedAt: sql`now()` })
        .where(and(eq(a.id, id), eq(a.orgId, ctx.orgId)))
      await logChange(tx, ctx, id, "reviewed", "Reviewed recent Stripe payments")
    })
    return data.map((p) => ({
      id: p.id,
      title: p.id,
      detail: `${p.livemode ? "Live" : "Test"} · ${p.status} · ${p.amount} ${p.currency.toUpperCase()} (minor units)`,
    }))
  }
  const term = "%" + search.replace(/[\\%_]/g, (m) => "\\" + m) + "%"
  if (target.kind === "contacts") {
    const rows = await db
      .select({ id: c.id, title: c.name, email: c.email, phone: c.phone, state: x.state })
      .from(c)
      .leftJoin(x, and(eq(x.appId, id), eq(x.recordId, c.id)))
      .where(and(eq(c.orgId, ctx.orgId), eq(c.isCustomer, true), ilike(c.name, term)))
      .orderBy(desc(c.updatedAt))
      .limit(50)
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      revision: revision(r.id, r.title, r.email, r.phone),
      detail: [r.email, r.phone].filter(Boolean).join(" · "),
      state: r.state,
    }))
  }
  const rows = await db
    .select({ id: b.id, title: s.name, start: b.startsAt, end: b.endsAt, state: x.state })
    .from(b)
    .innerJoin(s, and(eq(s.id, b.serviceId), eq(s.orgId, b.orgId)))
    .leftJoin(x, and(eq(x.appId, id), eq(x.recordId, b.id)))
    .where(
      and(
        eq(b.orgId, ctx.orgId),
        eq(b.status, "confirmed"),
        gte(b.startsAt, sql`now()`),
        ilike(s.name, term),
      ),
    )
    .orderBy(asc(b.startsAt))
    .limit(50)
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    revision: revision(r.id, r.title, r.start, r.end),
    detail: r.start.toISOString() + " – " + r.end.toISOString(),
    state: r.state,
  }))
}

export async function publish(ctx: Actor, id: string, recordId: string, reviewed: string) {
  const target = await provider(ctx, id)
  if (target.kind !== "calendar" && target.kind !== "contacts")
    throw new IntegrationError("Choose a Google connection.")
  const credentials = await fetch("https://oauth2.googleapis.com/token", {
    ...options,
    method: "POST",
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      client_id: target.clientId,
      client_secret: target.clientSecret,
      refresh_token: target.refreshToken,
      grant_type: "refresh_token",
    }),
  })
  if (!credentials.ok)
    throw new IntegrationError("Google authorization failed. Check the account grant.")
  const { access_token } = z
    .object({ access_token: z.string().min(1) })
    .parse(await credentials.json())
  function checkRevision(current: string) {
    if (reviewed !== current)
      throw new IntegrationError("The record changed. Find it again and review the new details.")
  }
  const request = await db.transaction(async (tx) => {
    await assertOwner(ctx, tx)
    const access = await available(ctx.orgId, tx)
    const [app] = await tx
      .select()
      .from(a)
      .where(and(eq(a.orgId, ctx.orgId), eq(a.id, id), isNull(a.revokedAt)))
      .for("share")
    if (!app) throw new IntegrationError("This connection was revoked.")
    let url: string, body: unknown
    if (target.kind === "calendar" && access.bookings) {
      const [r] = await tx
        .select({ summary: s.name, start: b.startsAt, end: b.endsAt })
        .from(b)
        .innerJoin(s, and(eq(s.id, b.serviceId), eq(s.orgId, b.orgId)))
        .where(
          and(
            eq(b.orgId, ctx.orgId),
            eq(b.id, recordId),
            eq(b.status, "confirmed"),
            gte(b.startsAt, sql`now()`),
          ),
        )
      if (!r) throw new IntegrationError("Choose an upcoming confirmed booking.")
      checkRevision(revision(recordId, r.summary, r.start, r.end))
      url =
        "https://www.googleapis.com/calendar/v3/calendars/" +
        encodeURIComponent(target.calendarId) +
        "/events"
      body = {
        id: recordId.replaceAll("-", ""),
        summary: r.summary,
        start: { dateTime: r.start.toISOString() },
        end: { dateTime: r.end.toISOString() },
      }
    } else if (target.kind === "contacts" && access.crm) {
      const [r] = await tx
        .select({ name: c.name, email: c.email, phone: c.phone })
        .from(c)
        .where(and(eq(c.id, recordId), eq(c.orgId, ctx.orgId), eq(c.isCustomer, true)))
      if (!r) throw new IntegrationError("Choose an existing customer.")
      checkRevision(revision(recordId, r.name, r.email, r.phone))
      url = "https://people.googleapis.com/v1/people:createContact"
      body = {
        names: [{ unstructuredName: r.name }],
        emailAddresses: r.email ? [{ value: r.email }] : [],
        phoneNumbers: r.phone ? [{ value: r.phone }] : [],
      }
    } else throw new IntegrationError("The source module is disabled.")
    const [claim] = await tx
      .insert(x)
      .values({ appId: id, recordId })
      .onConflictDoNothing()
      .returning()
    if (!claim)
      throw new IntegrationError("Already attempted. Check Google before sending another copy.")
    await logChange(
      tx,
      ctx,
      id,
      "export_requested",
      "Requested " + target.kind + " export: " + recordId,
    )
    return { url, body }
  })
  const res = await fetch(request.url, {
    ...options,
    signal: AbortSignal.timeout(8000),
    method: "POST",
    headers: { Authorization: "Bearer " + access_token, "Content-Type": "application/json" },
    body: JSON.stringify(request.body),
  }).catch(() => null)
  await res?.body?.cancel().catch(() => {})
  const rejected = res && [400, 401, 403, 404, 429].includes(res.status)
  await db.transaction(async (tx) => {
    const where = and(eq(x.appId, id), eq(x.recordId, recordId))
    if (rejected) await tx.delete(x).where(where)
    else
      await tx
        .update(x)
        .set({ state: res?.ok ? "sent" : "uncertain" })
        .where(where)
    if (res?.ok) await tx.update(a).set({ lastUsedAt: sql`now()` }).where(eq(a.id, id))
    await logChange(
      tx,
      ctx,
      id,
      "export_result",
      `Google ${target.kind} ${recordId}: ${res?.status ?? "unknown outcome"}`,
    )
  })
  if (!res?.ok)
    throw new IntegrationError(
      rejected
        ? "Google rejected this record. Check the grant and details before retrying."
        : "Delivery uncertain. Check Google before sending another copy.",
    )
}
