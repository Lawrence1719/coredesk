"use server"

import { AuthError } from "@templates/auth/guards"
import { formatMoney, parseMoney } from "@templates/core"
import { db } from "@templates/db"
import { auditLog } from "@templates/db/schema"
import { recordMoney } from "@templates/ledger"
import { sql } from "drizzle-orm"
import { z } from "zod"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"
import { requireModulePermission } from "@/lib/module-access"

const payment = z.object({
  orgId: z.uuid(),
  refId: z.uuid(),
  source: z.enum(["booking", "membership"]),
  method: z.enum(["cash", "card", "other"]),
  currency: z.string().length(3),
  priorCents: z.number().int().nonnegative(),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,13}(?:\.\d{1,2})?$/),
})
const fail = (error: string) => ({ ok: false, error }) as const
const stale = "The balance changed. Refresh and check the payments before continuing."

export async function collectServicePayment(input: z.input<typeof payment>) {
  const parsed = payment.safeParse(input)
  if (!parsed.success) return fail("Check the amount and payment method.")
  const { orgId, source, refId, currency, method, priorCents, amount } = parsed.data
  const amountCents = parseMoney(amount)
  if (!amountCents || (currency === "JPY" && amountCents % 100))
    return fail("Enter a positive amount in the charge currency. Use whole yen for JPY.")
  try {
    const { user } =
      source === "booking"
        ? await requireModulePermission("bookings", { booking: ["write"] }, orgId)
        : await requireModulePermission("memberships", { membership: ["sell"] }, orgId)
    return await db.transaction(async (tx) => {
      const [bill] = await tx.execute<{
        customer_id: string | null
        customer_name: string
        total_cents: string
        parent_id: string
        ref_type: string
      }>(sql`
        SELECT * FROM service_balance WHERE org_id=${orgId} AND source=${source} AND ref_id=${refId}
         AND currency=${currency} AND paid_via='later' AND paid_cents=${priorCents}
      `)
      if (!bill) return fail(stale)
      if (amountCents > Number(bill.total_cents) - priorCents)
        return fail("The amount exceeds the remaining balance.")
      const receipt = await recordMoney(tx, {
        orgId,
        source,
        refId,
        refType: bill.ref_type,
        amountCents,
        currency,
        priorCents,
        customerId: bill.customer_id,
        collectionMethod: method,
        createdBy: user.id,
        memo: bill.customer_name,
      })
      await tx.insert(auditLog).values({
        orgId,
        actorId: user.id,
        actorName: user.name,
        actorEmail: user.email,
        action: source + ".payment_recorded",
        targetType: source,
        targetId: bill.parent_id,
        summary: `Recorded ${formatMoney(amountCents, currency)} by ${method} for ${bill.customer_name}`,
        metadata: { refId, receiptId: receipt?.id, amountCents, currency, method },
      })
      return { ok: true } as const
    })
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    const cause = e instanceof Error ? (e.cause ?? e) : e
    const code = typeof cause === "object" && cause && "code" in cause ? cause.code : null
    if (e instanceof AuthError || code === "42501")
      return fail("Business or payment access changed. Reload to continue.")
    if (code === "23514" || code === "23505" || code === "40001") return fail(stale)
    throw e
  }
}
