import { statements } from "./permissions"

export const demoEmail = "demo@coredesk.example"
export const demoRole = "demo-visitor"

// Opt in to business operations explicitly. Never grant owner, security, billing,
// membership administration, file storage or outbound email permissions.
export const demoPermissions = JSON.stringify({
  customer: statements.customer,
  deal: statements.deal,
  project: statements.project,
  task: statements.task,
  invoice: ["read", "write", "void"],
  payment: statements.payment,
  inventory: statements.inventory,
  order: statements.order,
  booking: statements.booking,
  pos: statements.pos,
  hr: statements.hr,
  membership: statements.membership,
  approval: statements.approval,
  expense: statements.expense,
  purchase: statements.purchase,
  payable: statements.payable,
  production: statements.production,
  job: statements.job,
})
