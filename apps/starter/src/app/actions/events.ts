"use server"

import { AuthError, requirePermission } from "@templates/auth/guards"
import { retryDelivery } from "@templates/events"

import { flushEvents } from "@/lib/events"

/** Retries a delivery that gave up, now. Owners and admins (audit: read). */
export async function retryDeliveryAction(eventId: string, subscriber: string) {
  try {
    const { orgId } = await requirePermission({ audit: ["read"] })
    if (!(await retryDelivery(orgId, eventId, subscriber)))
      return { ok: false as const, error: "Nothing to retry." }
    await flushEvents(orgId)
    return { ok: true as const }
  } catch (e) {
    if (e instanceof AuthError)
      return { ok: false as const, error: "You don't have permission to do that." }
    throw e
  }
}
