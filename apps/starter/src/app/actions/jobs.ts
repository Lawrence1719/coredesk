"use server"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"

import "@/lib/retail"

import { AuthError, can } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { moduleEnabled } from "@templates/features"
import { InventoryError } from "@templates/inventory"
import { InvoiceError } from "@templates/invoicing"
import {
  addOtherCost,
  advanceStage,
  cancelJob,
  completeJob,
  createJob,
  deleteJob,
  invoiceJob,
  JobError,
  type JobInput,
  jobFromQuote,
  type LabourInput,
  logLabour,
  type MaterialInput,
  type OtherCostInput,
  removeCost,
  type SignOffInput,
  signOff,
  startJob,
  updateJob,
  useMaterial,
} from "@templates/jobs"
import { redirect } from "next/navigation"
import { flushEventsLater } from "@/lib/events"
import { requireModulePermission } from "@/lib/module-access"

export type JobResult =
  { ok: true; id?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(fn: () => Promise<{ id?: string } | undefined | void>): Promise<JobResult> {
  try {
    const r = await fn()
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (isMaintenanceError(e)) return paused
    // Stock shortages are keyed by product ID, not by these forms' input names.
    if (e instanceof InventoryError)
      return { ok: false, error: Object.values(e.fieldErrors ?? {}).join(". ") || e.message }
    if (e instanceof JobError || e instanceof InvoiceError)
      return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function ctxWith(permission: Permissions) {
  const { user, orgId } = await requireModulePermission("jobs", permission)
  flushEventsLater(orgId)
  return { orgId, user: { id: user.id, name: user.name, email: user.email } }
}

const write = { job: ["write"] } satisfies Permissions
const log = { job: ["log"] } satisfies Permissions
const manage = { job: ["manage"] } satisfies Permissions

export async function createJobAction(input: JobInput) {
  const r = await run(async () => ({ id: (await createJob(await ctxWith(write), input)).id }))
  if (r.ok && r.id) redirect(`/jobs/${r.id}`)
  return r
}

export async function jobFromQuoteAction(quoteId: string) {
  const r = await run(async () => ({ id: (await jobFromQuote(await ctxWith(write), quoteId)).id }))
  if (r.ok && r.id) redirect(`/jobs/${r.id}`)
  return r
}

export async function updateJobAction(id: string, input: JobInput) {
  return run(async () => {
    await updateJob(await ctxWith(write), id, input)
  })
}

export async function startJobAction(id: string) {
  return run(async () => {
    await startJob(await ctxWith({ job: ["write"], invoice: ["write"] }), id)
  })
}

export async function advanceStageAction(id: string, note: string) {
  return run(async () => {
    await advanceStage(await ctxWith(log), id, note)
  })
}

export async function signOffAction(id: string, input: SignOffInput) {
  return run(async () => {
    await signOff(await ctxWith(write), id, input)
  })
}

export async function completeJobAction(id: string) {
  return run(async () => {
    await completeJob(await ctxWith(write), id)
  })
}

export async function cancelJobAction(id: string, reason: string) {
  return run(async () => {
    await cancelJob(await ctxWith(manage), id, String(reason ?? ""))
  })
}

export async function deleteJobAction(id: string) {
  const r = await run(async () => {
    await deleteJob(await ctxWith(write), id)
  })
  if (r.ok) redirect("/jobs")
  return r
}

export async function invoiceJobAction(id: string) {
  const r = await run(async () => ({
    id: (await invoiceJob(await ctxWith({ job: ["manage"], invoice: ["write"] }), id)).id,
  }))
  if (r.ok && r.id) redirect(`/invoices/${r.id}`)
  return r
}

export async function logLabourAction(id: string, input: LabourInput) {
  return run(async () => {
    await logLabour(await ctxWith(log), id, input)
  })
}

export async function useMaterialAction(id: string, input: MaterialInput) {
  return run(async () => {
    const ctx = await ctxWith({ job: ["log"] })
    await requireModulePermission("inventory", { inventory: ["move"] }, ctx.orgId)
    await useMaterial(ctx, id, input)
  })
}

export async function addOtherCostAction(id: string, input: OtherCostInput) {
  return run(async () => {
    await addOtherCost(await ctxWith(write), id, input)
  })
}

export async function removeCostAction(costId: string) {
  return run(async () => {
    const ctx = await ctxWith(write)
    const canReturnStock =
      (await can({ inventory: ["move"] })) && (await moduleEnabled(ctx.orgId, "inventory"))
    await removeCost(ctx, costId, { canReturnStock })
  })
}
