"use server"
import { CreationConflict } from "@templates/db/creation"
import { FieldError, type FieldInput } from "@/lib/custom-fields"
import { fieldWriter } from "@/lib/custom-record"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"

import "@/lib/retail"
import { ApprovalError, ReviewPending } from "@templates/approvals"

import { AuthError } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import {
  type CountInput,
  changeProductStatuses,
  countStock,
  createLocation,
  createProduct,
  deleteProduct,
  InventoryError,
  type IssueInput,
  issueStock,
  type LocationInput,
  type ProductInput,
  type ReceiveInput,
  receiveStock,
  setLocationStatus,
  setProductStatus,
  type TransferInput,
  transferStock,
  updateLocation,
  updateProduct,
} from "@templates/inventory"
import { redirect } from "next/navigation"
import { flushEventsLater } from "@/lib/events"
import { requireModulePermission } from "@/lib/module-access"

export type InventoryResult =
  | { ok: true; pendingReview?: string; id?: string; sku?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function ctxWith(permission: Permissions, expectedOrgId?: string) {
  const { user, orgId } = await requireModulePermission("inventory", permission, expectedOrgId)
  // Whatever this action announces runs after the response.
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

async function run(
  fn: () => Promise<{ id?: string } | undefined | void>,
): Promise<InventoryResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof CreationConflict) return { ok: false, error: e.message }
    if (e instanceof FieldError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof ReviewPending) return { ok: true, pendingReview: e.requestId }
    if (e instanceof ApprovalError) return { ok: false, error: e.message }
    if (e instanceof InventoryError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

const manage = { inventory: ["manage"] } satisfies Permissions
const move = { inventory: ["move"] } satisfies Permissions

export async function saveProductAction(
  id: string | null,
  input: ProductInput,
  expectedOrgId?: string,
  custom?: FieldInput,
  requestId?: string,
) {
  return run(async () => {
    const ctx = await ctxWith(manage, expectedOrgId)
    const extend = fieldWriter(ctx, "product", custom)
    const row = id
      ? await updateProduct(ctx, id, input, extend)
      : await createProduct(ctx, input, extend, requestId ? { requestId, custom } : undefined)
    return { id: row.id, sku: row.sku }
  })
}

export async function setProductStatusAction(id: string, archived: boolean) {
  return run(async () => {
    await setProductStatus(await ctxWith(manage), id, archived ? "archived" : "active")
  })
}

export async function changeProductStatusesAction(orgId: string, archived: boolean, ids: string[]) {
  const result = await run(async () => {
    if (!orgId) throw new InventoryError("Reload the product list.", 400)
    await changeProductStatuses(await ctxWith(manage, orgId), ids, archived)
  })
  if (!result.ok) return result
  return {
    ok: true as const,
    message: `${ids.length} ${ids.length === 1 ? "product" : "products"} ${archived ? "archived" : "restored"}`,
  }
}

export async function deleteProductAction(id: string) {
  const r = await run(async () => {
    await deleteProduct(await ctxWith(manage), id)
  })
  if (r.ok) redirect("/inventory")
  return r
}

export async function receiveAction(productId: string, input: ReceiveInput) {
  return run(async () => {
    await receiveStock(await ctxWith(move), productId, input)
  })
}

export async function issueAction(productId: string, input: IssueInput) {
  return run(async () => {
    await issueStock(await ctxWith(move), productId, input)
  })
}

export async function transferAction(productId: string, input: TransferInput) {
  return run(async () => {
    await transferStock(await ctxWith(move), productId, input)
  })
}

export async function countAction(productId: string, input: CountInput) {
  return run(async () => {
    await countStock(await ctxWith({ inventory: ["adjust"] }), productId, input)
  })
}

export async function saveLocationAction(id: string | null, input: LocationInput) {
  return run(async () => {
    const ctx = await ctxWith(manage)
    const row = id ? await updateLocation(ctx, id, input) : await createLocation(ctx, input)
    return { id: row?.id }
  })
}

export async function setLocationStatusAction(id: string, archived: boolean) {
  return run(async () => {
    await setLocationStatus(await ctxWith(manage), id, archived ? "archived" : "active")
  })
}
