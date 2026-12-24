import "server-only"

import { can } from "@templates/auth/guards"
import type { Permissions } from "@templates/auth/permissions"
import { deskAccess } from "./desk-access"

// A readable workspace is not permission to add records. Keep this list in
// display order. The module's action remains the only place that writes.
const creators = [
  { kind: "customer", path: "/customers", permission: { customer: ["write"] } },
  { kind: "product", path: "/inventory", permission: { inventory: ["manage"] } },
  { kind: "invoice", path: "/invoices", permission: { invoice: ["write"] } },
  { kind: "expense", path: "/expenses", permission: { expense: ["submit"] } },
  { kind: "task", path: "/tasks", permission: { task: ["write"] } },
] as const satisfies readonly { kind: string; path: string; permission: Permissions }[]
export type CreateKind = (typeof creators)[number]["kind"]

export async function quickChoices() {
  const { allowed } = await deskAccess()
  const choices = await Promise.all(
    creators.map(async ({ kind, path, permission }) =>
      allowed.includes(path) && (await can(permission)) ? kind : null,
    ),
  )
  return choices.filter((k) => k !== null)
}
