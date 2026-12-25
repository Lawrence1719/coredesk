"use server"

import "@/lib/retail"

import { ApprovalError } from "@templates/approvals"
import { AuthError } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { InventoryError } from "@templates/inventory"
import {
  archiveBom,
  type BomInput,
  type CompletionInput,
  cancelWorkOrder,
  closeWorkOrder,
  completeWorkOrder,
  createWorkOrder,
  deleteWorkOrder,
  type IssueInput,
  issueMaterials,
  ProductionError,
  planSubassemblies,
  releaseWorkOrder,
  requestShortages,
  saveBom,
  updateWorkOrder,
  type WorkOrderInput,
} from "@templates/production"
import { PurchasingError } from "@templates/purchasing"
import { redirect } from "next/navigation"
import { flushEvents, flushEventsLater } from "@/lib/events"
import { requireModulePermission } from "@/lib/module-access"

export type ProductionResult =
  | { ok: true; id?: string; count?: number; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ id?: string; count?: number; message?: string } | undefined | void>,
): Promise<ProductionResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    // Stock shortages are keyed by product ID, not by these forms' input names.
    if (e instanceof InventoryError)
      return { ok: false, error: Object.values(e.fieldErrors ?? {}).join(". ") || e.message }
    if (e instanceof ProductionError || e instanceof PurchasingError || e instanceof ApprovalError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission: Permissions) {
  const { user, orgId } = await requireModulePermission("production", permission)
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

const write = { production: ["write"] } satisfies Permissions
const complete = { production: ["complete"] } satisfies Permissions
const manage = { production: ["manage"] } satisfies Permissions

export async function saveBomAction(productId: string, input: BomInput) {
  return run(async () => ({ id: (await saveBom(await ctxWith(manage), productId, input)).id }))
}

export async function archiveBomAction(productId: string) {
  return run(async () => {
    await archiveBom(await ctxWith(manage), productId)
  })
}

export async function createWorkOrderAction(input: WorkOrderInput) {
  const r = await run(async () => ({ id: (await createWorkOrder(await ctxWith(write), input)).id }))
  if (r.ok && r.id) redirect(`/production/work-orders/${r.id}`)
  return r
}

export async function updateWorkOrderAction(id: string, input: WorkOrderInput) {
  return run(async () => {
    await updateWorkOrder(await ctxWith(write), id, input)
  })
}

export async function releaseWorkOrderAction(id: string) {
  return run(async () => {
    const r = await releaseWorkOrder(await ctxWith(write), id)
    return r.requestId
      ? { message: "Released. Short materials were sent to Purchasing as a request." }
      : undefined
  })
}

export async function issueMaterialsAction(id: string, input: IssueInput) {
  return run(async () => {
    await issueMaterials(await ctxWith(complete), id, input)
  })
}

export async function completeWorkOrderAction(id: string, input: CompletionInput) {
  return run(async () => {
    const ctx = await ctxWith(complete)
    const r = await completeWorkOrder(ctx, id, input)
    await flushEvents(ctx.orgId)
    return { id: r.completion.id }
  })
}

export async function closeWorkOrderAction(id: string) {
  return run(async () => {
    await closeWorkOrder(await ctxWith(write), id)
  })
}

export async function cancelWorkOrderAction(id: string, reason: string) {
  return run(async () => {
    await cancelWorkOrder(await ctxWith(write), id, String(reason ?? ""))
  })
}

export async function deleteWorkOrderAction(id: string) {
  const r = await run(async () => {
    await deleteWorkOrder(await ctxWith(write), id)
  })
  if (r.ok) redirect("/production/work-orders")
  return r
}

export async function requestShortagesAction() {
  return run(async () => {
    const ctx = await ctxWith({ production: ["manage"], purchase: ["request"] })
    const r = await requestShortages(ctx)
    return r ? { id: r.id } : { message: "No additional materials need to be requested." }
  })
}

export async function planSubassembliesAction() {
  return run(async () => {
    const made = await planSubassemblies(await ctxWith(manage))
    return { count: made.length }
  })
}
