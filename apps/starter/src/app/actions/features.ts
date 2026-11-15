"use server"

import { AuthError, requirePermission } from "@templates/auth/guards"
import { FeaturesError, setFeatures } from "@templates/features"
import { revalidatePath } from "next/cache"

export type FeaturesResult = { ok: true } | { ok: false; error: string }

/** Changes some features. Owners and admins (organization: update). */
export async function setFeaturesAction(patch: unknown): Promise<FeaturesResult> {
  try {
    const { user, orgId } = await requirePermission({ organization: ["update"] })
    await setFeatures({ orgId, user: { id: user.id } }, patch)
    // The sidebar and every module page read these.
    revalidatePath("/", "layout")
    return { ok: true }
  } catch (e) {
    if (e instanceof FeaturesError) return { ok: false, error: e.message }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}
