"use server"
import { can } from "@templates/auth/guards"
import { db } from "@templates/db"
import { auditLog, crmActivity, customer } from "@templates/db/schema"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { contactAccess, decideLink } from "@/lib/contacts"
import { FieldError, type FieldInput } from "@/lib/custom-fields"
import { fieldWriter } from "@/lib/custom-record"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"

export async function changeContactLink(expectedOrgId: string, input: unknown) {
  const ctx = await contactAccess()
  if (expectedOrgId !== ctx.orgId || !ctx.owner)
    return { ok: false, error: "Check your active business and owner access." }
  const done = await decideLink(ctx, input).catch(() => false)
  return done
    ? { ok: true as const }
    : {
        ok: false as const,
        error:
          "These records changed or are already linked. Refresh and review the originals again.",
      }
}

export async function addCustomerRole(expectedOrgId: string, id: string, fields?: FieldInput) {
  const a = await contactAccess()
  if (
    a.orgId !== expectedOrgId ||
    !a.customers ||
    !a.suppliers ||
    !z.uuid().safeParse(id).success ||
    !(await can({ customer: ["write"] })) ||
    !(await can({ purchase: ["order"] }))
  )
    return {
      ok: false as const,
      error: "Check your active business and access to Sales and Buying.",
    }
  try {
    return await db.transaction(async (tx) => {
      const [added] = await tx
        .update(customer)
        .set({ isCustomer: true })
        .where(
          and(
            eq(customer.orgId, a.orgId),
            eq(customer.id, id),
            eq(customer.isSupplier, true),
            eq(customer.isCustomer, false),
          ),
        )
        .returning({ name: customer.name })
      if (!added)
        return {
          ok: false as const,
          error: "This supplier changed or is already a customer. Refresh and try again.",
        }
      await fieldWriter(a, "customer", fields)(tx, id)
      const summary = "Added the customer role to " + added.name
      await tx.insert(crmActivity).values({
        orgId: a.orgId,
        customerId: id,
        createdBy: a.user.id,
        kind: "system",
        body: summary,
      })
      await tx.insert(auditLog).values({
        orgId: a.orgId,
        actorId: a.user.id,
        actorName: a.user.name,
        actorEmail: a.user.email,
        action: "directory.customer_added",
        summary,
        targetType: "customer",
        targetId: id,
      })
      return { ok: true as const }
    })
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof FieldError)
      return { ok: false as const, error: e.message, fieldErrors: e.fieldErrors }
    throw e
  }
}
