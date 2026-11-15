import { createHash, timingSafeEqual } from "node:crypto"

import { db } from "@templates/db"
import { invoice } from "@templates/db/schema"
import { chaseOverdueInvoices } from "@templates/invoicing"
import { runMembershipJobs } from "@templates/memberships"
import { and, eq } from "drizzle-orm"

/**
 * The business's scheduled work, in one call: membership renewals and
 * reminders, and chase tasks for overdue invoices. Call it from a scheduler
 * (Vercel Cron, GitHub Actions, cron) with `Authorization: Bearer $CRON_SECRET`,
 * e.g. hourly. Every step is safe to repeat.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16)
    return Response.json(
      { error: "Set CRON_SECRET (16+ characters) to enable scheduled jobs." },
      { status: 503 },
    )
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? ""
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(secret).digest()
  if (!timingSafeEqual(a, b)) return Response.json({ error: "Unauthorized" }, { status: 401 })

  const memberships = await runMembershipJobs()
  const orgs = await db
    .selectDistinct({ orgId: invoice.orgId })
    .from(invoice)
    .where(and(eq(invoice.kind, "invoice"), eq(invoice.status, "sent")))
  let chased = 0
  for (const { orgId } of orgs) chased += await chaseOverdueInvoices(orgId)
  return Response.json(
    { memberships, invoices: { chaseTasksRaised: chased } },
    { headers: { "Cache-Control": "no-store" } },
  )
}
