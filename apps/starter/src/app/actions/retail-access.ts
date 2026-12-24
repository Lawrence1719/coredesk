"use server"
import { requireOrg } from "@templates/auth/guards"
import { type AccessChange, AccessError, changeAccess } from "@/lib/retail-access"
export async function saveAccess(change: AccessChange) {
  try {
    const id = await changeAccess(await requireOrg(), change)
    return { ok: true as const, id }
  } catch (e) {
    if (e instanceof AccessError) return { ok: false as const, error: e.message }
    throw e
  }
}
