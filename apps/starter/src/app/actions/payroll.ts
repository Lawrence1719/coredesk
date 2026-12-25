"use server"

import { AuthError } from "@templates/auth/guards"
import { changePayroll, HrError, type PayrollCommand } from "@templates/hr"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"
import { requireModulePermission } from "@/lib/module-access"

export async function payrollAction(input: PayrollCommand) {
  try {
    const ctx = await requireModulePermission("hr", { hr: ["manage"] }, input?.orgId)
    await changePayroll(ctx, input)
    return { ok: true } as const
  } catch (error) {
    if (isMaintenanceError(error)) return paused
    if (error instanceof HrError) return { ok: false, error: error.message } as const
    if (error instanceof AuthError)
      return {
        ok: false,
        error: "Business or payroll access changed. Reload to continue.",
      } as const
    throw error
  }
}
