import { EVENT_LABELS, type EventType } from "@templates/events/definitions"
import type { ModuleKey } from "@templates/features/definitions"

export const kinds = [
  "api",
  "webhook",
  "email",
  "slack",
  "store",
  "calendar",
  "contacts",
  "stripe",
] as const
export type Kind = (typeof kinds)[number]
export const providers = {
  calendar: {
    name: "Google Calendar",
    description: "Send a confirmed booking’s service and time to a Google calendar.",
  },
  contacts: {
    name: "Google Contacts",
    description: "Send a selected customer’s name, email and phone to Google.",
  },
  stripe: {
    name: "Stripe",
    description: "Review recent payment amounts and statuses without changing the books.",
  },
  api: { name: "Event API", description: "Let an app read selected events with a read-only key." },
  webhook: {
    name: "Webhook",
    description: "Send signed event notifications to an approved HTTPS endpoint.",
  },
  email: { name: "Email", description: "Send event alerts to an approved email address." },
  slack: { name: "Slack", description: "Notify a team channel when something happens." },
  store: {
    name: "Online store",
    description:
      "Issue a key to create draft sales orders. Your team reviews them before fulfillment.",
  },
} satisfies Record<Kind, { name: string; description: string }>

// Explicit grants only. Never export a new event or a cross-module approval by default.
export const eventModules: Partial<Record<EventType, ModuleKey>> = {
  "deal.won": "crm",
  "sale.completed": "pos",
  "sale.refunded": "pos",
  "invoice.paid": "invoicing",
  "stock.low": "inventory",
  "booking.completed": "bookings",
  "membership.joined": "memberships",
  "membership.renewed": "memberships",
  "leave.approved": "hr",
  "expense.approved": "expenses",
  "purchase_request.approved": "purchasing",
  "purchase_order.approved": "purchasing",
  "purchase_order.sent": "purchasing",
  "goods.received": "purchasing",
  "purchase.returned": "purchasing",
  "order.confirmed": "orders",
  "work_order.released": "production",
  "work_order.completed": "production",
  "job.started": "jobs",
  "job.completed": "jobs",
  "bill.approved": "payables",
  "bill.paid": "payables",
  "supplier.paid": "payables",
  "supplier.credited": "payables",
}

export const fixedScopes: Partial<Record<Kind, string>> = {
  store: "orders.draft",
  calendar: "bookings.export",
  contacts: "customers.export",
  stripe: "payments.read",
}
export function label(scope: string) {
  if (scope === "bookings.export") return "Send confirmed bookings"
  if (scope === "customers.export") return "Send customer details"
  if (scope === "payments.read") return "Read Stripe payments"
  return scope === "orders.draft"
    ? "Create draft orders"
    : (EVENT_LABELS[scope as EventType] ?? scope)
}
