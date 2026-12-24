/**
 * Deployment metadata, not permissions or database migrations. "requires" is
 * the current business-package import graph; it never auto-enables features.
 * Projects and Tasks have distinct switches but share one package.
 */
export const MODULE_CATALOG = {
  crm: {
    title: "Customers and deals",
    description: "Contacts, companies and a sales pipeline.",
    packageName: "@templates/crm",
    requires: [],
  },
  orders: {
    title: "Orders",
    description: "Sales orders, picking and delivery.",
    packageName: "@templates/orders",
    requires: ["invoicing", "inventory"],
  },
  purchasing: {
    title: "Purchasing",
    description: "Suppliers, purchase requests, orders, receiving and returns.",
    packageName: "@templates/purchasing",
    requires: ["inventory"],
  },
  payables: {
    title: "Bills to pay",
    description: "Supplier bills checked against orders, payments and credits.",
    packageName: "@templates/payables",
    requires: [],
  },
  production: {
    title: "Production",
    description: "Recipes, work orders, material planning and product costs.",
    packageName: "@templates/production",
    requires: ["purchasing", "inventory"],
  },
  jobs: {
    title: "Jobs",
    description: "Custom work to a customer's spec: stages, materials, labour, sign-off, billing.",
    packageName: "@templates/jobs",
    requires: ["invoicing", "inventory"],
  },
  pos: {
    title: "Point of sale",
    description: "A till for walk-in sales, shifts and refunds.",
    packageName: "@templates/pos",
    requires: [],
  },
  invoicing: {
    title: "Invoices",
    description: "Quotes, invoices and payments received.",
    packageName: "@templates/invoicing",
    requires: ["tasks"],
  },
  bookings: {
    title: "Bookings",
    description: "Appointments for services, staff and rooms.",
    packageName: "@templates/bookings",
    requires: ["invoicing"],
  },
  memberships: {
    title: "Memberships",
    description: "Plans, renewals and check-ins.",
    packageName: "@templates/memberships",
    requires: ["invoicing"],
  },
  hr: {
    title: "Staff",
    description: "People, departments, time and leave.",
    packageName: "@templates/hr",
    requires: [],
  },
  inventory: {
    title: "Inventory",
    description: "Products, stock levels and reordering.",
    packageName: "@templates/inventory",
    requires: [],
  },
  tasks: {
    title: "Tasks",
    description: "To-dos, including ones the system raises.",
    packageName: "@templates/tasks",
    requires: [],
  },
  projects: {
    title: "Projects",
    description: "Boards that group tasks.",
    packageName: "@templates/tasks",
    requires: [],
  },
  files: {
    title: "Files",
    description: "Shared documents and attachments.",
    packageName: "@templates/files",
    requires: [],
  },
  forms: {
    title: "Forms",
    description: "Intake forms and surveys.",
    packageName: "@templates/forms",
    requires: [],
  },
  expenses: {
    title: "Expenses",
    description: "Money spent, with optional approval.",
    packageName: "@templates/expenses",
    requires: [],
  },
} as const

export type ModuleKey = keyof typeof MODULE_CATALOG
export const MODULES = Object.freeze(Object.keys(MODULE_CATALOG) as ModuleKey[])
/** Presets select modules, never user permissions or approval policies. */
export const BUSINESS_PRESETS: ReadonlyArray<{
  id: string
  title: string
  modules: readonly ModuleKey[]
}> = [
  { id: "inventory", title: "Inventory only", modules: ["inventory"] },
  { id: "pos", title: "POS only", modules: ["pos"] },
  { id: "shop", title: "Retail shop · Inventory + POS", modules: ["inventory", "pos"] },
  { id: "services", title: "Services", modules: ["crm", "bookings", "invoicing", "tasks"] },
  {
    id: "distribution",
    title: "Distribution",
    modules: ["crm", "inventory", "orders", "purchasing", "payables", "invoicing", "tasks"],
  },
  { id: "full", title: "Full suite", modules: MODULES },
]

export const MODULE_LABELS = Object.fromEntries(
  MODULES.map((key) => {
    const { title, description } = MODULE_CATALOG[key]
    return [key, { title, description }]
  }),
) as Record<ModuleKey, { title: string; description: string }>

export function isModuleKey(key: string): key is ModuleKey {
  return Object.hasOwn(MODULE_CATALOG, key)
}

// Keep the permission tuple literal so each host can type-check it against its own auth catalog.
function page<const K extends ModuleKey, const P extends Record<string, string[]>>(
  feature: K,
  title: string,
  href: string,
  permission: P,
) {
  return { feature, title, href, permission }
}

export const MODULE_PAGES = {
  customers: page("crm", "Customers", "/customers", { customer: ["read"] }),
  deals: page("crm", "Deals", "/deals", { deal: ["read"] }),
  orders: page("orders", "Orders", "/orders", { order: ["read"] }),
  pos: page("pos", "Point of sale", "/pos", { pos: ["read"] }),
  invoicing: page("invoicing", "Invoices", "/invoices", { invoice: ["read"] }),
  bookings: page("bookings", "Bookings", "/bookings", { booking: ["read"] }),
  memberships: page("memberships", "Memberships", "/memberships", { membership: ["read"] }),
  hr: page("hr", "Staff", "/hr", { hr: ["self"] }),
  myTime: page("hr", "My time & leave", "/hr/me", { hr: ["self"] }),
  purchasing: page("purchasing", "Purchasing", "/purchasing", { purchase: ["read"] }),
  payables: page("payables", "Bills to pay", "/payables", { payable: ["read"] }),
  jobs: page("jobs", "Jobs", "/jobs", { job: ["read"] }),
  production: page("production", "Production", "/production", { production: ["read"] }),
  inventory: page("inventory", "Inventory", "/inventory", { inventory: ["read"] }),
  expenses: page("expenses", "Expenses", "/expenses", { expense: ["submit"] }),
  tasks: page("tasks", "Tasks", "/tasks", { task: ["read"] }),
  projects: page("projects", "Projects", "/projects", { project: ["read"] }),
  files: page("files", "Files", "/files", { file: ["read"] }),
  forms: page("forms", "Forms", "/forms", { form: ["manage"] }),
} as const

export type ModuleFlags = Record<ModuleKey, boolean>
type BusinessPackage = (typeof MODULE_CATALOG)[ModuleKey]["packageName"]

/** Resolve business packages in dependency order. Selection is not authorization:
 * the host must still check each page's permission and enforce access on writes. */
export function planModules(selected: readonly string[]) {
  const modules = Object.fromEntries(MODULES.map((key) => [key, false])) as ModuleFlags
  const packages = new Set<BusinessPackage>()
  const visiting = new Set<ModuleKey>()

  function visit(key: ModuleKey) {
    const entry = MODULE_CATALOG[key]
    if (packages.has(entry.packageName)) return
    if (visiting.has(key)) throw new Error(`Circular module dependency: ${key}`)
    visiting.add(key)
    for (const dependency of entry.requires) visit(dependency)
    visiting.delete(key)
    packages.add(entry.packageName)
  }

  for (const key of selected) {
    if (!isModuleKey(key)) throw new Error(`Unknown module: ${key}`)
    modules[key] = true
    visit(key)
  }

  return {
    modules,
    packages: [...packages],
    pages: Object.values(MODULE_PAGES).filter((page) => modules[page.feature]),
  }
}

export function planPreset(id: string) {
  const preset = BUSINESS_PRESETS.find((p) => p.id === id)
  if (!preset) throw new Error("Unknown business preset: " + id)
  return planModules(preset.modules)
}

// POS owns the decision to issue or return stock; Inventory owns the movement.
// Keep installer guidance with the switches used by the checkout service.
export const POS_STOCK = {
  owner: MODULE_CATALOG.pos.packageName,
  requires: ["pos", "inventory"],
  label: "Stock at checkout and returns",
  whenEnabled:
    "Assign stock locations to registers and enter opening counts for goods you want to track. Previous sales won’t change.",
  withoutInventory:
    "Tracked goods cannot be sold or returned to stock without Inventory. Services and untracked items remain available.",
} as const

// These are runtime prerequisites, not permission grants or automation preferences.
export const MODULE_INTEGRATIONS = {
  "pos.stock": POS_STOCK.requires,
  "pos.customers": ["pos", "crm"],
  "pos.memberDiscounts": ["pos", "crm", "memberships"],
  "pos.clockIn": ["pos", "hr"],
  "inventory.reorders": ["inventory", "tasks"],
  "invoicing.collections": ["invoicing", "tasks"],
  "memberships.renewalInvoices": ["memberships", "invoicing"],
  "crm.orders": ["crm", "orders"],
  "inventory.purchasing": ["inventory", "purchasing"],
  "inventory.production": ["inventory", "production"],
  "orders.production": ["orders", "production"],
} as const satisfies Record<string, readonly ModuleKey[]>

export function integrationEnabled(modules: ModuleFlags, key: keyof typeof MODULE_INTEGRATIONS) {
  return MODULE_INTEGRATIONS[key].every((module) => modules[module] === true)
}
