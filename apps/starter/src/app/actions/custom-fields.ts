"use server"
import { AuthError } from "@templates/auth/guards"
import { db } from "@templates/db"
import { catalogItem } from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import { and, eq } from "drizzle-orm"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { FieldError, type FieldInput } from "@/lib/custom-fields"
import { editField, type FieldEdit, fieldWriter } from "@/lib/custom-record"
import { isMaintenanceError, paused } from "@/lib/maintenance-error"
import { requireModulePermission } from "@/lib/module-access"
import { activeCatalog } from "@/lib/record-access"

function failure(e: unknown) {
  if (isMaintenanceError(e)) return { error: paused.error }
  if (e instanceof AuthError) return { error: "You no longer have permission to make this change." }
  if (e instanceof FieldError) return { error: e.message, fieldErrors: e.fieldErrors }
  throw e
}
export async function changeFieldAction(input: FieldEdit) {
  try {
    await editField(input)
    revalidatePath("/", "layout")
    return { ok: true as const }
  } catch (e) {
    return failure(e)
  }
}
export async function saveCatalogFieldsAction(orgId: string, id: string, custom: FieldInput) {
  try {
    const ctx = await requireModulePermission("pos", { pos: ["manage", "read"] }, orgId)
    if (!z.uuid().safeParse(id).success) throw new FieldError("Item not found.")
    const { business } = await getFeatures(orgId)
    await db.transaction(async (tx) => {
      const [item] = await tx
        .select({ id: catalogItem.id })
        .from(catalogItem)
        .where(and(activeCatalog(orgId, business.currency), eq(catalogItem.id, id)))
        .for("update")
      if (!item) throw new FieldError("Item no longer available.")
      await fieldWriter(ctx, "catalog_item", custom)(tx, id)
    })
    revalidatePath("/pos/catalog/" + id)
    return { ok: true as const }
  } catch (e) {
    return failure(e)
  }
}
