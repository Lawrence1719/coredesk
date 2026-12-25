"use server"

import { AuthError, can } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import {
  type ActivityInput,
  addContact,
  type ContactInput,
  CrmError,
  type CustomerInput,
  createCustomer,
  createDeal,
  DEAL_STAGES,
  type DealInput,
  deleteActivity,
  deleteContact,
  deleteCustomer,
  deleteDeal,
  logActivity,
  moveDeal,
  updateContact,
  updateCustomer,
  updateDeal,
} from "@templates/crm"
import { orderForDeal } from "@templates/orders"
import { redirect } from "next/navigation"
import { z } from "zod"
import { FieldError, type FieldInput } from "@/lib/custom-fields"
import { fieldWriter } from "@/lib/custom-record"
import { flushEvents, flushEventsLater } from "@/lib/events"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"
import { requireModulePermission } from "@/lib/module-access"

export type CrmResult =
  | { ok: true; id?: string; orderId?: string; orderNumber?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function ctxWith(permission: Permissions, expectedOrgId?: string) {
  const { user, orgId } = await requireModulePermission("crm", permission, expectedOrgId)
  // Whatever this action announces runs after the response.
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

/** Turns expected errors into a result the form can show; anything else is a real bug and throws. */
async function run(
  fn: () => Promise<{ id?: string; orderId?: string; orderNumber?: string } | undefined | void>,
): Promise<CrmResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof FieldError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof CrmError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

const write = { customer: ["write"] } satisfies Permissions
const dealWrite = { deal: ["write"] } satisfies Permissions

// ---------- Customers ----------

export async function createCustomerAction(
  input: CustomerInput,
  expectedOrgId?: string,
  custom?: FieldInput,
) {
  return run(async () => {
    const ctx = await ctxWith(write, expectedOrgId)
    return { id: (await createCustomer(ctx, input, fieldWriter(ctx, "customer", custom))).id }
  })
}

export async function updateCustomerAction(
  id: string,
  input: CustomerInput,
  expectedOrgId?: string,
  custom?: FieldInput,
) {
  return run(async () => {
    const ctx = await ctxWith(write, expectedOrgId)
    await updateCustomer(ctx, id, input, fieldWriter(ctx, "customer", custom))
    return { id }
  })
}

export async function deleteCustomerAction(id: string) {
  const r = await run(async () => {
    await deleteCustomer(await ctxWith({ customer: ["delete"] }), id)
  })
  if (r.ok) redirect("/customers")
  return r
}

// ---------- Contacts ----------

export async function addContactAction(customerId: string, input: ContactInput) {
  return run(async () => ({ id: (await addContact(await ctxWith(write), customerId, input)).id }))
}

export async function updateContactAction(id: string, input: ContactInput) {
  return run(async () => {
    await updateContact(await ctxWith(write), id, input)
  })
}

export async function deleteContactAction(id: string) {
  return run(async () => {
    await deleteContact(await ctxWith(write), id)
  })
}

// ---------- Timeline ----------

export async function logActivityAction(customerId: string, input: ActivityInput) {
  return run(async () => {
    await logActivity(await ctxWith(write), customerId, input)
  })
}

export async function deleteActivityAction(id: string) {
  return run(async () => {
    const ctx = await ctxWith(write)
    await deleteActivity(ctx, id, { canDeleteAny: await can({ customer: ["delete"] }) })
  })
}

// ---------- Deals ----------

export async function createDealAction(customerId: string, input: DealInput) {
  return run(async () => ({
    id: (await createDeal(await ctxWith(dealWrite), customerId, input)).id,
  }))
}

export async function updateDealAction(id: string, input: DealInput) {
  return run(async () => {
    await updateDeal(await ctxWith(dealWrite), id, input)
  })
}

const stageSchema = z.enum(DEAL_STAGES)

export async function moveDealAction(id: string, stage: string) {
  return run(async () => {
    const parsed = stageSchema.safeParse(stage)
    if (!parsed.success) throw new CrmError("Unknown stage.", 400)
    const ctx = await ctxWith(dealWrite)
    await moveDeal(ctx, id, parsed.data)
    // Orders: a won deal becomes a draft order (an event subscriber does it).
    // Run it now so the board can link to the order.
    if (parsed.data === "won") {
      await flushEvents(ctx.orgId)
      const order = await orderForDeal(ctx.orgId, id)
      if (order && (await can({ order: ["read"] })))
        return { orderId: order.id, orderNumber: order.number }
    }
  })
}

export async function deleteDealAction(id: string) {
  return run(async () => {
    await deleteDeal(await ctxWith({ deal: ["delete"] }), id)
  })
}
