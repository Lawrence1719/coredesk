# Business events

Modules announce what happened ("a deal was won", "an invoice was paid"); other modules react, without the two knowing about each other. This is how new modules plug into old ones.

## How it works

- **Outbox.** `emit(tx, …)` writes the event in the same transaction as the change, so an event exists exactly when the change committed. Events are append-only (a trigger refuses edits and deletes).
- **Subscribers.** `subscribe(name, type, handler)` registers a reaction. The starter wires every subscriber in one place, `apps/starter/src/lib/events.ts`.
- **Dispatch.** `dispatchPending()` runs subscribers for events they haven't handled. The starter runs it after every server action (with `after()`, so it doesn't slow the response) and from the hourly cron.
- **Exactly one runner.** Each (event, subscriber) pair is claimed before it runs, with a 5-minute lease, so racing dispatchers never run the same work twice at once.
- **Retries.** A failing subscriber is retried after 1, 4, 16, 64 minutes and so on (6 attempts), then left "failed" with its error. Owners and admins can retry it from **Settings → Event log**.

Subscribers run **at least once**: after a crash between the work and the "done" mark, they run again. Make the work idempotent (check first, or rely on a unique key).

## Using it

```ts
import { emit, subscribe } from "@templates/events"

// In a module, inside its transaction:
await emit(tx, {
  orgId,
  type: "invoice.paid",
  payload: { invoiceId, customerId, totalCents, currency },
  ref: { type: "invoice", id: invoiceId },
  actorId: user.id,
})

// In the app's wiring:
subscribe("crm.thank-you", "invoice.paid", async (e) => {
  await sendThankYou(e.orgId, e.payload.customerId)
})
```

Event types and payloads are typed in `src/definitions.ts` (`EventMap`).

## Events today

| Event                       | From        |
| --------------------------- | ----------- |
| `deal.won`                  | CRM         |
| `sale.completed`            | POS         |
| `sale.refunded`             | POS         |
| `invoice.paid`              | Invoicing   |
| `stock.low`                 | Inventory   |
| `booking.completed`         | Bookings    |
| `membership.joined`         | Memberships |
| `membership.renewed`        | Memberships |
| `leave.approved`            | Staff & HR  |
| `approval.requested`        | Approvals   |
| `approval.decided`          | Approvals   |
| `expense.approved`          | Expenses    |
| `purchase_request.approved` | Purchasing  |
| `purchase_order.approved`   | Purchasing  |
| `purchase_order.sent`       | Purchasing  |
| `goods.received`            | Purchasing  |
| `purchase.returned`         | Purchasing  |

## Setup

`pnpm --filter @templates/db db:migrate` creates `business_event` and `business_event_delivery`. It needs the Auth module.
