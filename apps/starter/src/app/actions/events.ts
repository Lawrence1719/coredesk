"use server"

import { audit } from "@templates/audit"
import { AuthError, requirePermission } from "@templates/auth/guards"
import { retryDeliveryNow } from "@templates/events"
import { z } from "zod"

import { registerSubscribers } from "@/lib/events"

const failure = {
  stale: "This delivery changed or is no longer due. Check the latest status.",
  unavailable: "This connection is unavailable. Reconcile the original record before retrying.",
  disabled: "The required module or automation is disabled. Review business settings first.",
  failed: "Delivery failed again. Check the error before retrying.",
}

export async function retryDeliveryAction(
  orgId: string,
  eventId: string,
  subscriber: string,
  attempts: number,
) {
  try {
    const ctx = await requirePermission({ audit: ["read", "retry"] })
    if (
      ctx.orgId !== orgId ||
      !z.uuid().safeParse(eventId).success ||
      typeof subscriber !== "string" ||
      !/^[a-z0-9_.:-]{1,80}$/.test(subscriber) ||
      !Number.isSafeInteger(attempts) ||
      attempts < 1
    )
      return { ok: false as const, error: failure.stale }

    registerSubscribers()
    const outcome = await retryDeliveryNow(ctx.orgId, eventId, subscriber, attempts)
    if (outcome === "done" || outcome === "failed") {
      await audit(ctx, "event.retried", `Retried ${subscriber}: ${outcome}`, {
        target: { type: "business_event", id: eventId },
        metadata: { subscriber, attempt: attempts + 1, outcome },
      })
    }
    if (outcome !== "done") return { ok: false as const, error: failure[outcome] }
    return { ok: true as const }
  } catch (e) {
    if (e instanceof AuthError)
      return { ok: false as const, error: "You don't have permission to do that." }
    throw e
  }
}
