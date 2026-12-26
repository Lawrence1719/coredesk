// Match path segments, not record IDs or search terms. More specific pages win.
export const guides = {
  dashboard: ["desk", "Navigate Desk"],
  "my-work": ["desk", "My work"],
  notifications: ["desk", "Notifications"],
  workflows: ["workflows", "Workflow map"],
  approvals: ["approvals", "Approvals"],
  pos: ["till", "Sales and shifts"],
  "pos/setup": ["shop", "POS setup"],
  "pos/catalog": ["catalog", "POS item catalog"],
  "pos/sales": ["refunds", "Receipts and refunds"],
  inventory: ["inventory", "Products and stock"],
  contacts: ["contacts", "Contacts"],
  sales: ["crm", "Customers and deals"],
  customers: ["crm", "Customers and deals"],
  deals: ["crm", "Customers and deals"],
  orders: ["orders", "Sales orders"],
  invoices: ["invoices", "Quotes and invoices"],
  purchasing: ["purchasing", "Purchasing"],
  payables: ["bills", "Bills to pay"],
  expenses: ["expenses", "Expenses"],
  finance: ["finance", "Balances and cash flow"],
  hr: ["time", "Staff and attendance"],
  "hr/leave": ["leave", "Leave requests"],
  "hr/payroll": ["payroll", "Payroll"],
  bookings: ["bookings", "Bookings"],
  memberships: ["memberships", "Memberships"],
  jobs: ["jobs", "Customer jobs"],
  production: ["production", "Production"],
  projects: ["tasks", "Tasks and projects"],
  tasks: ["tasks", "Tasks and projects"],
  files: ["files", "Files and forms"],
  forms: ["files", "Files and forms"],
  settings: ["account", "Account and business"],
  "settings/access": ["sites", "Site access"],
  "settings/approvals": ["approvals", "Approval rules"],
  "settings/roles": ["roles", "People and roles"],
  "settings/maintenance": ["maintenance", "System & maintenance"],
  "settings/integrations": ["integrations", "Connect apps"],
  "settings/custom-fields": ["fields", "Custom fields"],
  "settings/modules": ["modules", "Choose modules"],
  "settings/features": ["modules", "Module features"],
  "settings/setup": ["modules", "Business setup"],
  "settings/ui-kit": ["components", "Interface components"],
  "settings/events": ["support", "Troubleshooting and logs"],
  "settings/audit-log": ["support", "Troubleshooting and logs"],
} as const

export function manualGuide(pathname: string) {
  const [, workspace, page] = pathname.split("/")
  for (const key of [workspace + "/" + page, workspace]) {
    if (key && Object.hasOwn(guides, key)) return guides[key as keyof typeof guides]
  }
}
