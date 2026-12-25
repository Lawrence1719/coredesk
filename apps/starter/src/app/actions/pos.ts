"use server"
import { CreationConflict } from "@templates/db/creation"
import { FieldError, type FieldInput } from "@/lib/custom-fields"
import { fieldWriter } from "@/lib/custom-record"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"

import "@/lib/retail"
import { ApprovalError, ReviewPending } from "@templates/approvals"
import { AuthError, can } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import {
  type CatalogChange,
  CatalogConflict,
  catalogChangeSchema,
  changeCatalogItem,
  createCatalogItem,
  type UntrackedInput,
  untrackedInputSchema,
} from "@templates/catalog"
import { InventoryError } from "@templates/inventory"
import {
  type CashMovementInput,
  type CheckoutInput,
  type CloseShiftInput,
  checkout,
  closeShift,
  getPosSettings,
  type OpenShiftInput,
  openShift,
  PosError,
  type RefundInput,
  type RegisterInput,
  recordCashMovement,
  refundSale,
  type SettingsInput,
  saveRegister,
  setRegisterStatus,
  updatePosSettings,
} from "@templates/pos"
import { flushEventsLater } from "@/lib/events"
import { requireModulePermission } from "@/lib/module-access"
import { startTracking, type TrackingInput } from "@/lib/track-catalog"

export type PosResult =
  | {
      ok: true
      pendingReview?: string
      sku?: string
      id?: string
      number?: string
      changeCents?: number
      totalCents?: number
      replay?: boolean
    }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function ctxWith(permission: Permissions, expectedOrgId?: string) {
  const { user, orgId } = await requireModulePermission("pos", permission, expectedOrgId)
  // Whatever this action announces runs after the response.
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

async function run(
  fn: () => Promise<Omit<Extract<PosResult, { ok: true }>, "ok"> | undefined | void>,
): Promise<PosResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof CreationConflict) return { ok: false, error: e.message }
    if (e instanceof FieldError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof ReviewPending) return { ok: true, pendingReview: e.requestId }
    if (e instanceof ApprovalError) return { ok: false, error: e.message }
    if (e instanceof PosError || e instanceof InventoryError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

const sell = { pos: ["sell"] } satisfies Permissions
const manage = { pos: ["manage"] } satisfies Permissions

// ---------- The till ----------

export async function checkoutAction(input: CheckoutInput) {
  return run(async () => {
    const ctx = await ctxWith(sell)
    const r = await checkout(ctx, input, { canOverrideDiscount: await can(manage) })
    return {
      id: r.sale.id,
      number: r.sale.number,
      totalCents: r.sale.totalCents,
      changeCents: r.changeCents,
      replay: r.replay,
    }
  })
}

export async function openShiftAction(registerId: string, input: OpenShiftInput) {
  return run(async () => ({ id: (await openShift(await ctxWith(sell), registerId, input)).id }))
}

export async function cashMovementAction(shiftId: string, input: CashMovementInput) {
  return run(async () => {
    await recordCashMovement(await ctxWith(sell), shiftId, input)
  })
}

/** Cashiers close their own drawer; the count is blind, so the expected amount isn't shown first. */
export async function closeShiftAction(shiftId: string, input: CloseShiftInput) {
  return run(async () => ({ id: (await closeShift(await ctxWith(sell), shiftId, input)).id }))
}

export async function refundAction(saleId: string, input: RefundInput) {
  return run(async () => ({
    id: (await refundSale(await ctxWith({ pos: ["refund"] }), saleId, input)).id,
  }))
}

// ---------- Setup (admins) ----------

export async function savePosSettingsAction(input: SettingsInput) {
  return run(async () => {
    await updatePosSettings(await ctxWith(manage), input)
  })
}

export async function saveRegisterAction(id: string | null, input: RegisterInput) {
  return run(async () => ({ id: (await saveRegister(await ctxWith(manage), id, input)).id }))
}

export async function setRegisterStatusAction(id: string, archived: boolean) {
  return run(async () => {
    await setRegisterStatus(await ctxWith(manage), id, archived ? "archived" : "active")
  })
}

export async function createCatalogItemAction(
  input: Omit<UntrackedInput, "currency">,
  expectedCurrency?: string,
  expectedOrgId?: string,
  custom?: FieldInput,
  requestId?: string,
) {
  return run(async () => {
    const ctx = await ctxWith(manage, expectedOrgId)
    const { currency } = await getPosSettings(ctx)
    if (expectedCurrency !== undefined && currency !== expectedCurrency)
      throw new PosError("The till currency changed. Check the price and try again.", 409)
    const parsed = untrackedInputSchema.safeParse({ ...input, currency })
    if (!parsed.success)
      throw new PosError(
        "Check the item details.",
        400,
        Object.fromEntries(
          parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
        ),
      )
    try {
      const item = await createCatalogItem(
        ctx,
        { ...input, currency: parsed.data.currency },
        fieldWriter(ctx, "catalog_item", custom),
        requestId ? { requestId, custom } : undefined,
      )
      return { id: item.id, sku: item.sku }
    } catch (e) {
      if ((e as { cause?: { code?: string } }).cause?.code === "23505")
        throw new PosError("That SKU or barcode is already in use.", 409)
      throw e
    }
  })
}

export async function changeCatalogItemAction(orgId: string, input: CatalogChange) {
  return run(async () => {
    const ctx = await ctxWith(manage, orgId)
    const parsed = catalogChangeSchema.safeParse(input)
    if (!parsed.success) {
      const fields = parsed.error.issues.filter((i) => i.path[1] === "fields" && i.path[2])
      throw new PosError(
        "Check the item details and refresh the catalog if needed.",
        400,
        Object.fromEntries(fields.map((i) => [String(i.path[2]), i.message])),
      )
    }
    if ((await getPosSettings(ctx)).currency !== parsed.data.currency)
      throw new PosError("The till currency changed. Refresh the catalog.", 409)
    try {
      await changeCatalogItem(ctx, input)
    } catch (e) {
      if (e instanceof CatalogConflict) throw new PosError(e.message, 409)
      if ((e as { cause?: { code?: string } }).cause?.code === "23505")
        throw new PosError("That barcode is in use.", 409, {
          barcode: "Another POS item already uses this barcode.",
        })
      throw e
    }
  })
}

export async function startTrackingAction(
  input: TrackingInput,
  expectedOrgId?: string,
  custom?: FieldInput,
) {
  return run(async () => {
    const ctx = await ctxWith(manage, expectedOrgId)
    if (!(await can({ inventory: ["manage", "adjust"] }))) throw new AuthError("Forbidden", 403)
    const item = await startTracking(ctx, input, custom)
    return { id: item.id }
  })
}
