"use server"

import { ApprovalError } from "@templates/approvals"
import { AuthError } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import {
  applyCredit,
  type BillInput,
  type CreditInput,
  createBill,
  createCredit,
  deleteBill,
  deleteSupplierPayment,
  PayablesError,
  type PaymentInput,
  payBill,
  releaseHold,
  submitBill,
  updateBill,
  voidBill,
} from "@templates/payables"
import { redirect } from "next/navigation"
import { flushEventsLater } from "@/lib/events"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"
import { requireModulePermission } from "@/lib/module-access"

export type PayablesResult =
  | { ok: true; id?: string; status?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ id?: string; status?: string } | undefined | void>,
): Promise<PayablesResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof PayablesError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof ApprovalError) return { ok: false, error: e.message }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission: Permissions) {
  const { user, orgId } = await requireModulePermission("payables", permission)
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

const write = { payable: ["write"] } satisfies Permissions
const pay = { payable: ["pay"] } satisfies Permissions
const manage = { payable: ["manage"] } satisfies Permissions

export async function createBillAction(input: BillInput, submit: boolean) {
  const r = await run(async () => {
    const ctx = await ctxWith(write)
    if (input?.purchaseOrderId)
      await requireModulePermission("purchasing", { purchase: ["read"] }, ctx.orgId)
    const b = await createBill(ctx, input, { submit: submit === true })
    return { id: b.id }
  })
  if (r.ok && r.id) redirect(`/payables/bills/${r.id}`)
  return r
}

export async function updateBillAction(id: string, input: BillInput) {
  return run(async () => {
    const ctx = await ctxWith(write)
    if (input?.purchaseOrderId)
      await requireModulePermission("purchasing", { purchase: ["read"] }, ctx.orgId)
    await updateBill(ctx, id, input)
  })
}

export async function submitBillAction(id: string) {
  return run(async () => ({ status: (await submitBill(await ctxWith(write), id)).status }))
}

export async function releaseHoldAction(id: string, note: string) {
  return run(async () => {
    await releaseHold(await ctxWith(manage), id, String(note ?? ""))
  })
}

export async function voidBillAction(id: string, reason: string) {
  return run(async () => {
    await voidBill(await ctxWith(manage), id, String(reason ?? ""))
  })
}

export async function deleteBillAction(id: string) {
  const r = await run(async () => {
    await deleteBill(await ctxWith(write), id)
  })
  if (r.ok) redirect("/payables/bills")
  return r
}

export async function payBillAction(billId: string, input: PaymentInput) {
  return run(async () => ({ id: (await payBill(await ctxWith(pay), billId, input)).payment.id }))
}

export async function deletePaymentAction(paymentId: string) {
  return run(async () => {
    await deleteSupplierPayment(await ctxWith(manage), paymentId)
  })
}

export async function createCreditAction(input: CreditInput) {
  return run(async () => ({ id: (await createCredit(await ctxWith(write), input)).id }))
}

export async function applyCreditAction(creditId: string, billId: string) {
  return run(async () => {
    await applyCredit(await ctxWith(pay), creditId, billId)
  })
}
