import "server-only"

import { AuthError, requirePermission } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { type ModuleKey, moduleEnabled } from "@templates/features"

/** Actions and route handlers can be called without ever rendering the module layout. */
export async function requireModulePermission(
  key: ModuleKey,
  permission: Permissions,
  expectedOrgId?: string,
) {
  const ctx = await requirePermission(permission)
  // A form opened before a switch in another tab must not write to the new business.
  if (expectedOrgId !== undefined && ctx.orgId !== expectedOrgId)
    throw new AuthError("Business changed", 403)
  if (!(await moduleEnabled(ctx.orgId, key))) throw new AuthError("Forbidden", 403)
  return ctx
}
