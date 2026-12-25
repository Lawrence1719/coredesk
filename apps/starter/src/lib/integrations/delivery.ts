import "server-only"
import { createHmac } from "node:crypto"
import { db } from "@templates/db"
import {
  connectedApp as a,
  integrationDelivery as d,
  businessEvent as e,
} from "@templates/db/schema"
import { MAX_ATTEMPTS, retryDelayMs } from "@templates/events/definitions"
import { and, eq, isNull, sql } from "drizzle-orm"
import { envelope } from "./api"
import { label } from "./catalog"
import { destinations, type Target } from "./config"
import { type Actor, assertOwner, available, IntegrationError, logChange } from "./registry"

async function send(
  target: Extract<Target, { kind: "email" | "slack" | "webhook" }>,
  event: ReturnType<typeof envelope>,
  appId: string,
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  const text = `CoreDesk · ${label(event.type)} · ${event.occurredAt} · Event ${event.id}`
  let url: string, body: string
  switch (target.kind) {
    case "webhook": {
      url = target.url
      body = JSON.stringify(event)
      const timestamp = String(Math.floor(Date.now() / 1000))
      headers["X-CoreDesk-Timestamp"] = timestamp
      headers["X-CoreDesk-Signature"] =
        "sha256=" +
        createHmac("sha256", target.secret)
          .update(timestamp + "." + body)
          .digest("hex")
      headers["Idempotency-Key"] = event.id
      break
    }
    case "slack":
      url = target.url
      body = JSON.stringify({ text })
      break
    case "email":
      url = "https://api.resend.com/emails"
      headers.Authorization = "Bearer " + process.env.RESEND_API_KEY
      headers["Idempotency-Key"] = appId + ":" + event.id
      body = JSON.stringify({
        from: process.env.EMAIL_FROM ?? "CoreDesk <onboarding@resend.dev>",
        to: target.to,
        subject: "CoreDesk: " + label(event.type),
        text,
      })
  }
  const res = await fetch(url, {
    method: "POST",
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  })
  await res.body?.cancel()
  return { ok: res.ok, result: "HTTP " + res.status }
}

type Claim = { id: number; attempts: number }
async function deliver(claim: Claim) {
  const [row] = await db
    .select({ app: a, event: e })
    .from(d)
    .innerJoin(a, eq(a.id, d.appId))
    .innerJoin(e, and(eq(e.id, d.eventId), eq(e.orgId, a.orgId)))
    .where(
      and(
        eq(d.id, claim.id),
        eq(d.attempts, claim.attempts),
        eq(d.status, "running"),
        isNull(a.revokedAt),
      ),
    )
  if (!row) return false
  const { app, event } = row
  let outcome = { ok: false, result: "Source disabled" }
  const enabled: Set<string> = new Set((await available(app.orgId)).scopes)
  if (app.scopes.includes(event.type) && enabled.has(event.type)) {
    const target = destinations(app.orgId).find((t) => t.id === app.target && t.kind === app.kind)
    outcome =
      target && (target.kind === "slack" || target.kind === "webhook" || target.kind === "email")
        ? await send(target, envelope(event), app.id).catch(() => ({
            ok: false,
            result: "Connection failed",
          }))
        : { ok: false, result: "Destination unavailable" }
  }
  const retry = !outcome.ok && claim.attempts < MAX_ATTEMPTS && outcome.result !== "Source disabled"
  return db.transaction(async (tx) => {
    const [saved] = await tx
      .update(d)
      .set({
        status: outcome.ok ? "done" : "failed",
        handledAt: sql`now()`,
        result: outcome.result,
        nextAt: retry
          ? sql`now()+make_interval(secs=>${retryDelayMs(claim.attempts) / 1000})`
          : null,
      })
      .where(and(eq(d.id, claim.id), eq(d.status, "running"), eq(d.attempts, claim.attempts)))
      .returning({ id: d.id })
    if (saved && outcome.ok)
      await tx
        .update(a)
        .set({ lastUsedAt: sql`now()` })
        .where(and(eq(a.id, app.id), isNull(a.revokedAt)))
    return !!saved && outcome.ok
  })
}

// One bounded batch. SQL claims expire if a worker dies; late workers cannot overwrite a later attempt.
export async function dispatchIntegrations(orgId?: string) {
  const claims = await db.execute<Claim>(sql`
 with due as (
 select d.id from integration_delivery d join connected_app a on a.id=d.app_id
 where not business_paused(a.org_id) and a.revoked_at is null and a.kind in ('webhook','email','slack') and d.next_at<=now()
 and d.status<>'done' ${orgId ? sql`and a.org_id=${orgId}` : sql``}
 order by d.next_at,d.id limit 12 for update of d skip locked
 )
 update integration_delivery d set status='running', attempts=attempts+1,next_at=now()+interval '5 minutes'
 from due where d.id=due.id returning d.id::text as id,d.attempts`)
  const results = await Promise.all(
    claims.map((c) => deliver({ id: Number(c.id), attempts: c.attempts })),
  )
  const done = results.filter(Boolean).length
  return { done, failed: results.length - done }
}

export async function retry(ctx: Actor, id: number, attempts: number) {
  const claim = await db.transaction(async (tx) => {
    await assertOwner(ctx, tx)
    const [row] = await tx.execute<{ app_id: string; attempts: number }>(sql`
 update integration_delivery d set status='running',attempts=d.attempts+1,next_at=now()+interval '5 minutes'
 from connected_app a where d.id=${id} and d.app_id=a.id and a.org_id=${ctx.orgId} and a.revoked_at is null
 and not business_paused(a.org_id) and a.kind in ('webhook','email','slack') and d.status='failed' and d.attempts=${attempts}
 returning d.app_id,d.attempts`)
    if (!row) throw new IntegrationError("This attempt changed. Refresh the activity list.")
    await logChange(
      tx,
      ctx,
      row.app_id,
      "retried",
      `Requested delivery ${id}, attempt ${row.attempts}`,
    )
    return { id, attempts: row.attempts }
  })
  return deliver(claim)
}
