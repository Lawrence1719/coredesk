"use server"

import { AuthError } from "@templates/auth/guards"
import {
  addPresetRoles,
  createRole,
  deleteRole,
  RoleError,
  type RoleInput,
  updateRole,
} from "@templates/auth/roles"
import { revalidatePath } from "next/cache"

export type RoleResult =
  | { ok: true; name?: string; added?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

async function run(
  fn: () => Promise<{ name?: string; added?: number } | void>,
): Promise<RoleResult> {
  try {
    const r = await fn()
    revalidatePath("/settings/roles")
    revalidatePath("/settings/organization")
    return { ok: true, ...(r ?? {}) }
  } catch (e) {
    if (e instanceof RoleError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors }
    if (e instanceof AuthError) return { ok: false, error: "You don't have permission to do that." }
    throw e
  }
}

export async function createRoleAction(input: RoleInput) {
  return run(() => createRole(input))
}

export async function updateRoleAction(name: string, input: RoleInput) {
  return run(() => updateRole(name, input))
}

export async function deleteRoleAction(name: string) {
  return run(() => deleteRole(name))
}

export async function addPresetRolesAction() {
  return run(() => addPresetRoles())
}
