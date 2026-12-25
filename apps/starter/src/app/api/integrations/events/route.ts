import { db } from "@templates/db"
import {
  connectedApp as a,
  integrationDelivery as d,
  businessEvent as e,
} from "@templates/db/schema"
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm"
import { authenticate, envelope, response } from "@/lib/integrations/api"
import { available } from "@/lib/integrations/registry"

export async function GET(req: Request) {
  const app = await authenticate(req, "api")
  if (!app) return response({ error: "Invalid event key." }, 401)
  const after = Number(new URL(req.url).searchParams.get("after") ?? 0)
  if (!Number.isSafeInteger(after) || after < 0) return response({ error: "Invalid cursor." }, 400)
  return db.transaction(async (tx) => {
    const [active] = await tx
      .update(a)
      .set({ lastUsedAt: sql`now()` })
      .where(and(eq(a.id, app.id), isNull(a.revokedAt)))
      .returning({ id: a.id })
    if (!active) return response({ error: "Invalid event key." }, 401)
    const { scopes } = await available(app.orgId, tx)
    const grants = scopes.filter((s) => app.scopes.includes(s))
    if (!grants.length) return response({ error: "Event sources are disabled." }, 403)
    const rows = await tx
      .select({ cursor: d.id, event: e })
      .from(d)
      .innerJoin(e, eq(e.id, d.eventId))
      .where(
        and(eq(d.appId, app.id), eq(e.orgId, app.orgId), gt(d.id, after), inArray(e.type, grants)),
      )
      .orderBy(d.id)
      .limit(51)
    const page = rows.slice(0, 50)
    return response({
      events: page.map((row) => envelope(row.event)),
      after: page.at(-1)?.cursor ?? after,
      hasMore: rows.length > 50,
    })
  })
}
