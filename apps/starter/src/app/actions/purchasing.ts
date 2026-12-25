"use server"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"

import "@/lib/retail"

import { ApprovalError } from "@templates/approvals"
import { AuthError, can } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { InventoryError } from "@templates/inventory"
import {
  addQuote,
  cancelOrder,
  cancelRequest,
  chooseQuote,
  closeOrder,
  createOrder,
  createRequest,
  createSupplier,
  deleteOrder,
  deleteQuote,
  deleteSupplierPrice,
  markOrderSent,
  type OrderInput,
  ordersFromRequest,
  PurchasingError,
  type QuoteInput,
  type ReceiptInput,
  type RequestInput,
  type ReturnInput,
  receiveGoods,
  returnToSupplier,
  type SupplierInput,
  type SupplierPriceInput,
  setSupplierPrice,
  setSupplierRole,
  submitOrder,
  submitRequest,
  updateOrder,
  updateRequest,
  updateSupplier,
} from "@templates/purchasing"
import { redirect } from "next/navigation"
import { flushEvents, flushEventsLater } from "@/lib/events"
import { requireModulePermission } from "@/lib/module-access"

export type PurchasingResult =
  | { ok: true; id?: string; ids?: string[]; status?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ id?: string; ids?: string[]; status?: string } | undefined | void>,
): Promise<PurchasingResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof PurchasingError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof InventoryError || e instanceof ApprovalError)
      return { ok: false, error: e.message }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission: Permissions) {
  const { user, orgId } = await requireModulePermission("purchasing", permission)
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

const request = { purchase: ["request"] } satisfies Permissions
const order = { purchase: ["order"] } satisfies Permissions
const receive = { purchase: ["receive"] } satisfies Permissions
const manage = { purchase: ["manage"] } satisfies Permissions
const canManage = () => can(manage)

// ---------- Suppliers ----------

export async function createSupplierAction(input: SupplierInput) {
  return run(async () => ({ id: (await createSupplier(await ctxWith(order), input)).id }))
}

export async function updateSupplierAction(id: string, input: SupplierInput) {
  return run(async () => {
    await updateSupplier(await ctxWith(order), id, input)
  })
}

export async function setSupplierRoleAction(customerId: string, isSupplier: boolean) {
  return run(async () => {
    await setSupplierRole(await ctxWith(order), customerId, isSupplier === true)
  })
}

export async function setSupplierPriceAction(supplierId: string, input: SupplierPriceInput) {
  return run(async () => {
    await setSupplierPrice(await ctxWith(order), supplierId, input)
  })
}

export async function deleteSupplierPriceAction(id: string) {
  return run(async () => {
    await deleteSupplierPrice(await ctxWith(order), id)
  })
}

// ---------- Requests ----------

export async function createRequestAction(input: RequestInput, submit: boolean) {
  const r = await run(async () => {
    const ctx = await ctxWith(request)
    const row = await createRequest(ctx, input)
    if (submit) await submitRequest(ctx, row.id, { canManage: true })
    return { id: row.id }
  })
  if (r.ok && r.id) redirect(`/purchasing/requests/${r.id}`)
  return r
}

export async function updateRequestAction(id: string, input: RequestInput) {
  return run(async () => {
    await updateRequest(await ctxWith(request), id, input, { canManage: await canManage() })
  })
}

export async function submitRequestAction(id: string) {
  return run(async () => {
    const ctx = await ctxWith(request)
    const a = await submitRequest(ctx, id, { canManage: await canManage() })
    return { status: a.status }
  })
}

export async function cancelRequestAction(id: string) {
  return run(async () => {
    await cancelRequest(await ctxWith(request), id, { canManage: await canManage() })
  })
}

export async function addQuoteAction(requestId: string, input: QuoteInput) {
  return run(async () => ({ id: (await addQuote(await ctxWith(order), requestId, input)).id }))
}

export async function chooseQuoteAction(quoteId: string) {
  return run(async () => {
    await chooseQuote(await ctxWith(order), quoteId)
  })
}

export async function deleteQuoteAction(quoteId: string) {
  return run(async () => {
    await deleteQuote(await ctxWith(order), quoteId)
  })
}

export async function ordersFromRequestAction(requestId: string, locationId: string) {
  return run(async () => {
    const created = await ordersFromRequest(await ctxWith(order), requestId, {
      locationId: locationId || null,
    })
    return { ids: created.map((o) => o.id) }
  })
}

// ---------- Orders ----------

export async function createOrderAction(input: OrderInput) {
  const r = await run(async () => ({ id: (await createOrder(await ctxWith(order), input)).id }))
  if (r.ok && r.id) redirect(`/purchasing/orders/${r.id}`)
  return r
}

export async function updateOrderAction(id: string, input: OrderInput) {
  return run(async () => {
    await updateOrder(await ctxWith(order), id, input)
  })
}

export async function submitOrderAction(id: string) {
  return run(async () => {
    const ctx = await ctxWith(order)
    const po = await submitOrder(ctx, id)
    return { status: po.status }
  })
}

export async function markOrderSentAction(id: string) {
  return run(async () => {
    await markOrderSent(await ctxWith(order), id)
  })
}

export async function cancelOrderAction(id: string, reason: string) {
  return run(async () => {
    await cancelOrder(await ctxWith(order), id, String(reason ?? ""))
  })
}

export async function closeOrderAction(id: string) {
  return run(async () => {
    await closeOrder(await ctxWith(order), id)
  })
}

export async function deleteOrderAction(id: string) {
  const r = await run(async () => {
    await deleteOrder(await ctxWith(order), id)
  })
  if (r.ok) redirect("/purchasing/orders")
  return r
}

export async function receiveGoodsAction(purchaseOrderId: string, input: ReceiptInput) {
  return run(async () => {
    const ctx = await ctxWith(receive)
    const r = await receiveGoods(ctx, purchaseOrderId, input)
    // Low-stock requests and tasks react right away.
    await flushEvents(ctx.orgId)
    return { id: r.receipt.id }
  })
}

export async function returnToSupplierAction(purchaseOrderId: string, input: ReturnInput) {
  return run(async () => ({
    id: (await returnToSupplier(await ctxWith(manage), purchaseOrderId, input)).id,
  }))
}
