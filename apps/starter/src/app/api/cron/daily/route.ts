import { createHash, timingSafeEqual } from "node:crypto"

import { db } from "@templates/db"
import { invoice } from "@templates/db/schema"
import { dispatchPending } from "@templates/events"
import { chaseOverdueInvoices } from "@templates/invoicing"
import { runMembershipJobs } from "@templates/memberships"
import { and, eq, sql } from "drizzle-orm"
import { runBriefs } from "@/lib/ai/service"
import { registerSubscribers } from "@/lib/events"
import { dispatchIntegrations } from "@/lib/integrations/delivery"
import { trackStep } from "@/lib/scheduler"

/**
 * The business's scheduled work, in one call: membership renewals and
 * reminders, chase tasks for overdue invoices, and any event subscribers
 * still waiting or due a retry. Call it from a scheduler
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

  const memberships = await trackStep("memberships", () => runMembershipJobs())
  const invoices = await trackStep("invoices", async () => {
    const orgs = await db
      .selectDistinct({ orgId: invoice.orgId })
      .from(invoice)
      .where(
        and(
          eq(invoice.kind, "invoice"),
          eq(invoice.status, "sent"),
          sql`not business_paused(${invoice.orgId})`,
        ),
      )
    let chased = 0
    for (const { orgId } of orgs) chased += await chaseOverdueInvoices(orgId)
    return { chaseTasksRaised: chased }
  })
  // Last, so it also picks up events the jobs above just announced.
  registerSubscribers()
  const events = await trackStep("events", () => dispatchPending({ limit: 1000 }))
  const integrations = await trackStep("integrations", () => dispatchIntegrations())
  return Response.json(
    {
      ai: await trackStep("ai", runBriefs),
      integrations,
      memberships,
      invoices,
      events,
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}
