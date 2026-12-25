"use server"
import { requireOrg } from "@templates/auth/guards"
import { db } from "@templates/db"
import { businessMaintenance } from "@templates/db/schema"
import { isOrgOwner } from "@templates/features"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"

const transition = z.object({
  revision: z.uuid().nullable(),
  minutes: z.literal([0, 15, 30, 60, 120]),
  reason: z.string().trim().max(160),
})
const stale = {
  ok: false,
  error: "The maintenance status changed. Refresh and try again.",
} as const
const denied = {
  ok: false,
  error: "Only the current business owner can change maintenance.",
} as const

export async function setMaintenance(expectedOrgId: string, raw: unknown) {
  const ctx = await requireOrg()
  const { orgId, user } = ctx
  if (orgId !== expectedOrgId) return denied
  const parsed = transition.safeParse(raw)
  if (!parsed.success || Boolean(parsed.data.minutes) !== Boolean(parsed.data.reason))
    return {
      ok: false,
      error: "Choose a duration and enter a short reason for your team.",
    } as const
  const { revision, minutes, reason } = parsed.data
  if (!revision && !minutes) return stale
  try {
    return await db.transaction(async (tx) => {
      if (!(await isOrgOwner(ctx, tx))) return denied
      const values = { changedBy: user.id, minutes, reason }
      const returning = { revision: businessMaintenance.revision }
      const [changed] = revision
        ? await tx
            .update(businessMaintenance)
            .set(values)
            .where(
              and(
                eq(businessMaintenance.orgId, orgId),
                eq(businessMaintenance.revision, revision),
                sql`business_paused(${orgId}) = ${minutes === 0}`,
              ),
            )
            .returning(returning)
        : await tx
            .insert(businessMaintenance)
            .values({ orgId, ...values })
            .onConflictDoNothing()
            .returning(returning)
      return changed ? { ok: true as const } : stale
    })
  } catch (error) {
    // A window can expire while waiting for an in-flight write.
    if (
      error instanceof Error &&
      error.cause instanceof Error &&
      error.cause.message.includes("The maintenance window changed")
    )
      return stale
    throw error
  }
}
