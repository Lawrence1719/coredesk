import "server-only"
import { db } from "@templates/db"
import { connectedApp as app, type BusinessEvent } from "@templates/db/schema"
import { and, eq, isNull } from "drizzle-orm"
import { digest } from "./registry"

export function response(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
}

export async function authenticate(req: Request, kind: "api" | "store") {
  const key = /^Bearer (cd_[\w-]{43})$/i.exec(req.headers.get("authorization") ?? "")?.[1]
  if (!key) return
  const [row] = await db
    .select({ id: app.id, orgId: app.orgId, scopes: app.scopes, createdBy: app.createdBy })
    .from(app)
    .where(and(eq(app.keyHash, digest(key)), eq(app.kind, kind), isNull(app.revokedAt)))
  return row
}

// Keep the external contract smaller than the internal event (no actor or unreviewed fields).
export function envelope(event: BusinessEvent) {
  const data: Record<string, string | number> = {}
  const payload = event.payload as Record<string, unknown>
  for (const field of [
    "totalCents",
    "amountCents",
    "valueCents",
    "acceptedCents",
    "quantityMilli",
    "producedMilli",
    "onHand",
    "reorderPoint",
  ]) {
    const value = payload?.[field]
    if (typeof value === "number") data[field] = value
  }
  if (typeof payload?.currency === "string" && /^[A-Z]{3}$/.test(payload.currency))
    data.currency = payload.currency
  return {
    id: event.id,
    type: event.type,
    occurredAt: event.occurredAt.toISOString(),
    recordId: event.refId,
    data,
  }
}
