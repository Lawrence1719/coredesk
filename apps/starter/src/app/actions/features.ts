"use server"

import { AuthError, requirePermission } from "@templates/auth/guards"
import { changeModules, FeaturesError, parsePatch, setFeatures } from "@templates/features"
import { revalidatePath } from "next/cache"

export type FeaturesResult = { ok: true } | { ok: false; error: string }

/** Changes some features. Owners and admins (organization: update). */
export async function setFeaturesAction(
  patch: unknown,
  expectedOrgId?: string,
): Promise<FeaturesResult> {
  try {
    const { user, orgId } = await requirePermission({ organization: ["update"] })
    if (expectedOrgId !== undefined && expectedOrgId !== orgId)
      return { ok: false, error: "Your active business changed. Reload settings and try again." }
    const policy = parsePatch(patch)
    if (!policy) return { ok: false, error: "Check your business settings and try again." }
    if (policy.modules) return { ok: false, error: "Use Modules to change the business selection." }
    await setFeatures({ orgId, user: { id: user.id } }, policy)
    // The sidebar and every module page read these.
    revalidatePath("/", "layout")
    return { ok: true }
  } catch (e) {
    if (e instanceof FeaturesError) return { ok: false, error: e.message }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

async function modules(input: unknown, mode: "review" | "apply") {
  try {
    const ctx = await requirePermission({ organization: ["update"] })
    const blockers = await changeModules(ctx, input, mode)
    if (mode === "apply") revalidatePath("/", "layout")
    return { ok: true as const, blockers }
  } catch (e) {
    if (e instanceof FeaturesError) return { ok: false as const, error: e.message }
    if (e instanceof AuthError)
      return { ok: false as const, error: "You don't have permission to change modules." }
    throw e
  }
}

export async function reviewModulesAction(input: unknown) {
  return modules(input, "review")
}
export async function applyModulesAction(input: unknown) {
  return modules(input, "apply")
}
