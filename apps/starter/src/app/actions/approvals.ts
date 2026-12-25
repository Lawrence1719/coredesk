"use server"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"

import "@/lib/retail"

import {
  ApprovalError,
  createRule,
  decide,
  deleteRule,
  type RuleInput,
  retailRequest,
  updateRule,
  withdrawRetail,
} from "@templates/approvals"
import { AuthError, requireOrg, requirePermission } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { scopedAccess } from "@templates/db/scope"
import { countStock, InventoryError } from "@templates/inventory"
import { PosError, refundSale, TENDERS } from "@templates/pos"
import { z } from "zod"
import { flushEventsLater } from "@/lib/events"
import { requireModulePermission } from "@/lib/module-access"

export type ApprovalResult =
  | { ok: true; id?: string; status?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ id?: string; status?: string } | undefined | void>,
): Promise<ApprovalResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    if (e instanceof ApprovalError || e instanceof InventoryError || e instanceof PosError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission?: Permissions) {
  const { user, orgId } = permission ? await requirePermission(permission) : await requireOrg()
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name } }
}

const manage = { approval: ["manage"] } satisfies Permissions

/** Anyone in the organization; the engine checks they're an approver for this step. */
export async function decideAction(requestId: string, approved: boolean, note: string) {
  return run(async () => {
    const r = await decide(await ctxWith(), requestId, { approved: approved === true, note })
    return { status: r.status }
  })
}

export async function createRuleAction(input: RuleInput) {
  return run(async () => ({ id: (await createRule(await ctxWith(manage), input)).id }))
}

export async function updateRuleAction(id: string, input: RuleInput) {
  return run(async () => {
    await updateRule(await ctxWith(manage), id, input)
  })
}

export async function deleteRuleAction(id: string) {
  return run(async () => {
    await deleteRule(await ctxWith(manage), id)
  })
}

const refundSnapshot = z.object({
  registerId: z.uuid(),
  tender: z.enum(TENDERS),
  reason: z.string(),
  restocked: z.boolean(),
  lines: z.array(z.object({ lineId: z.uuid(), quantity: z.number().int() })),
})
const countSnapshot = z.object({
  locationId: z.uuid(),
  counted: z.number().int(),
  note: z.string().nullish(),
})

// Only the request ID is accepted from the browser, never a new amount or target.
export async function completeReviewAction(id: string) {
  return run(async () => {
    const actor = await ctxWith()
    const row = await retailRequest(actor, id)
    const { scoped, allowed } = await scopedAccess(
      actor,
      row.docType === "pos_refund" ? "pos.execute" : "inventory.execute",
    )
    if (scoped && !allowed) throw new AuthError("Forbidden", 403)
    if (row.docType === "pos_refund") {
      const ctx = await requireModulePermission("pos", { pos: scoped ? ["read"] : ["refund"] })
      const s = refundSnapshot.parse(row.retailPayload)
      await refundSale(
        ctx,
        row.docId,
        {
          registerId: s.registerId,
          tender: s.tender,
          reason: s.reason,
          restock: s.restocked,
          lines: s.lines.map((l) => ({
            lineId: l.lineId,
            quantity: (l.quantity / 1000).toFixed(3),
          })),
        },
        id,
      )
    } else {
      const ctx = await requireModulePermission("inventory", {
        inventory: scoped ? ["read"] : ["adjust"],
      })
      const s = countSnapshot.parse(row.retailPayload)
      await countStock(
        ctx,
        row.docId,
        { locationId: s.locationId, counted: (s.counted / 1000).toFixed(3), note: s.note },
        id,
      )
    }
  })
}

export async function withdrawReviewAction(id: string) {
  return run(async () => {
    await withdrawRetail(await ctxWith(), id)
  })
}
