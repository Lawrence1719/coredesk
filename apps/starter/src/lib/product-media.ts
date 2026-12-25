import "server-only"

import { can } from "@templates/auth/guards"
import { db } from "@templates/db"
import { file } from "@templates/db/schema"
import { MAX_FILE_BYTES } from "@templates/files"
import { and, desc, eq, inArray } from "drizzle-orm"
import { deskAccess } from "./desk-access"

async function canReadProductFiles(orgId: string) {
  const desk = await deskAccess()
  return (
    desk.orgId === orgId && desk.allowed.includes("/inventory") && desk.allowed.includes("/files")
  )
}

// Only called for products already loaded by Inventory. Fetch one cover per
// visible product, not every attachment or a separate query per table row.
export async function productImages(orgId: string, ids: string[]) {
  const images = new Map<string, string>()
  if (!ids.length || !(await canReadProductFiles(orgId))) return images
  const rows = await db
    .selectDistinctOn([file.attachedToId], { productId: file.attachedToId, id: file.id })
    .from(file)
    .where(
      and(
        eq(file.orgId, orgId),
        eq(file.attachedToType, "product_image"),
        inArray(file.attachedToId, ids),
      ),
    )
    .orderBy(file.attachedToId, desc(file.createdAt), desc(file.id))
  for (const row of rows) if (row.productId) images.set(row.productId, row.id)
  return images
}

export async function productMedia(orgId: string, id?: string) {
  if (!MAX_FILE_BYTES) return undefined
  if (!(await canReadProductFiles(orgId)) || !(await can({ file: ["upload"] }))) return undefined
  return {
    maxBytes: MAX_FILE_BYTES,
    imageId: id ? (await productImages(orgId, [id])).get(id) : undefined,
  }
}
