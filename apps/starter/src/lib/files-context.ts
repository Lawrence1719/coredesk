import "server-only"

import { can, getSession } from "@coredesk/auth/guards"
import type { Permissions } from "@coredesk/auth/permissions"
import { moduleEnabled } from "@coredesk/features"
import { FileError, type FilesContext } from "@coredesk/files"
import { canAccessAttachment } from "./record-access"

/**
 * Builds the files context from the session for API routes.
 * Returns a JSON error response instead of redirecting (these are API calls).
 */
export async function filesContext(
  permission: Permissions,
): Promise<{ ctx: FilesContext; error?: never } | { ctx?: never; error: Response }> {
  const session = await getSession()
  const orgId = session?.session.activeOrganizationId
  if (!session || !orgId)
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) }
  const [allowed, canDeleteAny] = await Promise.all([can(permission), can({ file: ["delete"] })])
  if (!allowed || !(await moduleEnabled(orgId, "files")))
    return { error: Response.json({ error: "Forbidden" }, { status: 403 }) }
  const { id, name, email } = session.user
  return {
    ctx: {
      orgId,
      user: { id, name, email },
      canDeleteAny,
      async validateUpload(target, mime) {
        if (target.type !== "product_image") return
        if (!(await can({ inventory: ["manage"] }))) throw new FileError("Forbidden", 403)
        if (!mime.startsWith("image/"))
          throw new FileError("Choose a JPG, PNG, GIF or WebP image.", 415)
      },
      canAccessAttachment: (target) => canAccessAttachment(orgId, target),
    },
  }
}
