import type { Permissions, RoleName } from "./permissions"

/**
 * Plain-language names for every permission, grouped the way people think about the business.
 * The roles screen and "what can this role do" lists read from here; a test checks that
 * every action in `statements` appears exactly once.
 */
export type PermissionItem = { resource: string; action: string; label: string }
export type PermissionGroup = {
  key: string
  title: string
  /** The module in @templates/features this group belongs to, if any (dimmed when switched off). */
  module?: string
  items: PermissionItem[]
}

const g = (
  key: string,
  title: string,
  module: string | undefined,
  items: [resource: string, action: string, label: string][],
): PermissionGroup => ({
  key,
  title,
  module,
  items: items.map(([resource, action, label]) => ({ resource, action, label })),
})

export const PERMISSION_GROUPS: PermissionGroup[] = [
  g("business", "Business and people", undefined, [
    ["organization", "update", "Change the business name and features"],
    ["organization", "delete", "Delete the whole business"],
    ["invitation", "create", "Invite people"],
    ["invitation", "cancel", "Cancel invitations"],
    ["member", "create", "Add people directly"],
    ["member", "update", "Change people's roles"],
    ["member", "delete", "Remove people"],
    ["ac", "read", "See roles and what they can do"],
    ["ac", "create", "Create roles"],
    ["ac", "update", "Edit roles"],
    ["ac", "delete", "Delete roles"],
    ["billing", "read", "See the plan and billing"],
    ["billing", "update", "Change the plan and billing"],
    ["audit", "read", "See the audit and event logs"],
    ["audit", "retry", "Retry failed event deliveries"],
    ["approval", "read", "See every approval request"],
    ["approval", "manage", "Set approval rules"],
  ]),
  g("crm", "Customers and deals", "crm", [
    ["customer", "read", "See customers"],
    ["customer", "write", "Add and edit customers"],
    ["customer", "delete", "Delete customers"],
    ["deal", "read", "See the sales pipeline"],
    ["deal", "write", "Add and move deals"],
    ["deal", "delete", "Delete deals"],
  ]),
  g("orders", "Orders", "orders", [
    ["order", "read", "See orders"],
    ["order", "write", "Take and edit orders"],
    ["order", "confirm", "Confirm orders"],
    ["order", "fulfill", "Pick, pack and deliver"],
    ["order", "cancel", "Cancel orders"],
  ]),
  g("pos", "Point of sale", "pos", [
    ["pos", "read", "See sales and shifts"],
    ["finance", "read", "See and export POS costs and profit (requires sales access)"],
    ["pos", "sell", "Ring up sales and run a shift"],
    ["pos", "refund", "Give refunds"],
    ["pos", "manage", "Set up tills, big discounts and tax"],
  ]),
  g("invoicing", "Invoices and payments", "invoicing", [
    ["invoice", "read", "See quotes and invoices"],
    ["invoice", "write", "Draft quotes and invoices"],
    ["invoice", "send", "Send quotes and invoices"],
    ["invoice", "void", "Void invoices"],
    ["invoice", "settings", "Change invoice settings"],
    ["payment", "record", "Record payments received"],
    ["payment", "delete", "Delete recorded payments"],
  ]),
  g("bookings", "Bookings", "bookings", [
    ["booking", "read", "See the booking calendar"],
    ["booking", "write", "Book, confirm, cancel and record visit payments"],
    ["booking", "manage", "Set services, hours and booking rules"],
  ]),
  g("memberships", "Memberships", "memberships", [
    ["membership", "read", "See members and plans"],
    ["membership", "checkin", "Check people in"],
    ["membership", "sell", "Sign up, renew, pause and record membership payments"],
    ["membership", "manage", "Set plans, cancel and undo check-ins"],
  ]),
  g("inventory", "Inventory", "inventory", [
    ["inventory", "read", "See products and stock"],
    ["inventory", "move", "Receive, issue and transfer stock"],
    ["inventory", "adjust", "Count and correct stock"],
    ["inventory", "manage", "Edit products and the catalog"],
  ]),
  g("purchasing", "Purchasing", "purchasing", [
    ["purchase", "read", "See purchasing"],
    ["purchase", "request", "Ask for things to be bought"],
    ["purchase", "order", "Manage suppliers and send purchase orders"],
    ["purchase", "receive", "Receive deliveries"],
    ["purchase", "manage", "Return goods and change purchasing rules"],
  ]),
  g("payables", "Bills to pay", "payables", [
    ["payable", "read", "See supplier bills"],
    ["payable", "write", "Enter bills and credits"],
    ["payable", "pay", "Pay bills"],
    ["payable", "manage", "Release holds, void bills and undo payments"],
  ]),
  g("production", "Production", "production", [
    ["production", "read", "See production"],
    ["production", "write", "Plan and run work orders"],
    ["production", "complete", "Issue materials and report output"],
    ["production", "manage", "Manage recipes, stations, routes and production settings"],
    ["production", "dispatch", "Assign job cards"],
    ["production", "work", "Work on assigned job cards"],
    ["production", "schedule", "Set machine shifts and schedule job cards"],
    ["production", "cost", "Review production costs and variances"],
    ["production", "approve_time", "Review production card time"],
    ["production", "maintain", "Plan maintenance, report breakdowns and clear equipment"],
    ["production", "inspect", "Inspect output and approve quantities"],
    ["production", "dispose", "Authorize disposal of rejected output"],
    ["production", "receive", "Receive approved output into inventory"],
    ["production", "return", "Return unused materials to stock"],
    ["production", "review", "Review work order releases"],
  ]),
  g("jobs", "Jobs", "jobs", [
    ["job", "read", "See jobs"],
    ["job", "write", "Create, price and sign off jobs"],
    ["job", "log", "Log time and move jobs along"],
    ["job", "manage", "Cancel jobs"],
  ]),
  g("hr", "Staff", "hr", [
    ["hr", "self", "Clock in and ask for leave"],
    ["hr", "read", "See staff records"],
    ["hr", "approve", "Approve leave and timesheets"],
    ["hr", "manage", "Edit staff, pay and departments"],
  ]),
  g("expenses", "Expenses", "expenses", [
    ["expense", "submit", "Submit expenses"],
    ["expense", "read", "See everyone's expenses"],
    ["expense", "manage", "Change expense rules"],
  ]),
  g("tasks", "Tasks", "tasks", [
    ["task", "read", "See tasks"],
    ["task", "write", "Create and work tasks"],
    ["task", "delete", "Delete anyone's tasks"],
  ]),
  g("projects", "Projects", "projects", [
    ["project", "read", "See projects"],
    ["project", "manage", "Create and edit projects"],
  ]),
  g("files", "Files", "files", [
    ["file", "read", "See files"],
    ["file", "upload", "Upload files"],
    ["file", "delete", "Delete anyone's files"],
  ]),
  g("forms", "Forms", "forms", [
    ["form", "read", "Fill in staff forms"],
    ["form", "manage", "Build and publish forms"],
    ["response", "read", "Read form responses"],
  ]),
]

/** Resources that exist in Better Auth but aren't used by this app, so never shown. */
export const HIDDEN_RESOURCES = ["team"] as const

export type RoleInfo = { name: string; label: string; description: string }

/** The three roles defined in code. They can't be edited or deleted. */
export const BUILT_IN_ROLES: Record<RoleName, RoleInfo> = {
  owner: {
    name: "owner",
    label: "Owner",
    description: "Everything, including billing and deleting the business. One per business.",
  },
  admin: {
    name: "admin",
    label: "Admin",
    description: "Runs the business and its people, but can't delete it or change billing.",
  },
  member: {
    name: "member",
    label: "Member",
    description: "Day-to-day staff. Uses every module but can't change settings.",
  },
}

export type PresetRole = RoleInfo & { permission: Permissions }

/**
 * Ready-made job roles every new business gets. They're ordinary custom roles,
 * so each business can rename, edit or delete them.
 */
export const PRESET_ROLES: PresetRole[] = [
  {
    name: "manager",
    label: "Manager",
    description:
      "Runs daily operations and approves things, but doesn't manage people, roles or billing.",
    permission: {
      audit: ["read"],
      approval: ["read", "manage"],
      file: ["read", "upload", "delete"],
      form: ["read", "manage"],
      response: ["read"],
      customer: ["read", "write", "delete"],
      deal: ["read", "write", "delete"],
      project: ["read", "manage"],
      task: ["read", "write", "delete"],
      invoice: ["read", "write", "send"],
      payment: ["record"],
      inventory: ["read", "move", "adjust", "manage"],
      order: ["read", "write", "confirm", "fulfill", "cancel"],
      booking: ["read", "write", "manage"],
      pos: ["read", "sell", "refund", "manage"],
      hr: ["self", "read", "approve"],
      membership: ["read", "checkin", "sell", "manage"],
      expense: ["submit", "read"],
      purchase: ["read", "request", "order", "receive", "manage"],
      payable: ["read"],
      production: ["read", "write", "complete", "manage", "dispatch", "work", "review", "return"],
      job: ["read", "write", "log", "manage"],
    },
  },
  {
    name: "cashier",
    label: "Cashier",
    description: "Front counter: sells, takes orders and bookings, checks members in. No refunds.",
    permission: {
      file: ["read"],
      form: ["read"],
      customer: ["read", "write"],
      task: ["read", "write"],
      project: ["read"],
      invoice: ["read"],
      inventory: ["read"],
      order: ["read", "write", "confirm"],
      booking: ["read", "write"],
      pos: ["read", "sell"],
      hr: ["self"],
      membership: ["read", "checkin", "sell"],
      expense: ["submit"],
    },
  },
  {
    name: "accountant",
    label: "Accountant",
    description:
      "Money in and out: invoices, payments, supplier bills and expenses. Sees sales, can't sell.",
    permission: {
      audit: ["read"],
      billing: ["read"],
      finance: ["read"],
      approval: ["read"],
      file: ["read", "upload"],
      form: ["read"],
      customer: ["read", "write"],
      task: ["read", "write"],
      project: ["read"],
      invoice: ["read", "write", "send", "void", "settings"],
      payment: ["record", "delete"],
      inventory: ["read"],
      order: ["read"],
      pos: ["read"],
      hr: ["self", "read"],
      membership: ["read"],
      expense: ["submit", "read", "manage"],
      purchase: ["read"],
      payable: ["read", "write", "pay", "manage"],
      production: ["read"],
      job: ["read"],
    },
  },
  {
    name: "warehouse",
    label: "Warehouse",
    description:
      "Stock and deliveries: receives, moves and counts stock, packs orders, reports production.",
    permission: {
      file: ["read", "upload"],
      form: ["read"],
      task: ["read", "write"],
      project: ["read"],
      inventory: ["read", "move", "adjust"],
      order: ["read", "fulfill"],
      hr: ["self"],
      expense: ["submit"],
      purchase: ["read", "request", "receive"],
      production: ["read", "complete", "work"],
      job: ["read", "log"],
    },
  },
  {
    name: "viewer",
    label: "Viewer",
    description: "Can look at everything day to day but can't change anything. Good for advisers.",
    permission: {
      file: ["read"],
      customer: ["read"],
      deal: ["read"],
      project: ["read"],
      task: ["read"],
      invoice: ["read"],
      inventory: ["read"],
      order: ["read"],
      booking: ["read"],
      pos: ["read"],
      membership: ["read"],
      purchase: ["read"],
      payable: ["read"],
      production: ["read"],
      job: ["read"],
    },
  },
]

/** "shift lead" -> "Shift lead". Built-in and preset names get their proper label. */
export function roleLabel(name: string) {
  const known =
    BUILT_IN_ROLES[name as RoleName] ?? PRESET_ROLES.find((p) => p.name === name) ?? null
  if (known) return known.label
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Role names are lowercase words; Better Auth lowercases them anyway. */
export function normalizeRoleName(input: string) {
  return input.trim().toLowerCase().replace(/\s+/g, " ")
}

export const ROLE_NAME_PATTERN = /^[a-z0-9][a-z0-9 _-]{0,39}$/

/** Number of actions granted, counting only what the catalog shows. */
export function countPermissions(p: Permissions) {
  const shown = new Set(
    PERMISSION_GROUPS.flatMap((x) => x.items.map((i) => `${i.resource}:${i.action}`)),
  )
  let n = 0
  for (const [resource, actions] of Object.entries(p))
    for (const a of actions ?? []) if (shown.has(`${resource}:${a}`)) n++
  return n
}

export const TOTAL_PERMISSIONS = PERMISSION_GROUPS.reduce((n, x) => n + x.items.length, 0)

/** True when `have` includes every action in `need`. */
export function covers(have: Permissions, need: Permissions) {
  return Object.entries(need).every(([resource, actions]) =>
    (actions ?? []).every((a) =>
      ((have as Record<string, string[] | undefined>)[resource] ?? []).includes(a),
    ),
  )
}

/** Merges permission sets (a member can hold several roles, e.g. "admin,cashier"). */
export function mergePermissions(...sets: Permissions[]): Permissions {
  const out: Record<string, Set<string>> = {}
  for (const s of sets)
    for (const [r, actions] of Object.entries(s))
      for (const a of actions ?? []) (out[r] ??= new Set()).add(a)
  return Object.fromEntries(Object.entries(out).map(([r, v]) => [r, [...v]])) as Permissions
}
