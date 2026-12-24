# Business events

Modules announce what happened ("a deal was won", "an invoice was paid"); other modules react, without the two knowing about each other. This is how new modules plug into old ones.

## How it works

- **Outbox.** `emit(tx, …)` writes the event in the same transaction as the change, so an event exists exactly when the change committed. Events are append-only (a trigger refuses edits and deletes).
- **Subscribers.** The [starter wiring](../../apps/starter/src/lib/events.ts) registers reactions with `subscribe(name, type, handler, canRetry?)`. Keep names stable. For optional features, supply a manual retry policy that checks the business’s current settings. The handler must also enforce its own business rules on normal runs.
- **Automatic discovery.** `dispatchPending()` looks for events strictly newer than 14 days, oldest first. It runs after relevant actions and from the scheduled job. Failures back off (1, 4, 16, 64, 256 minutes) until six attempts have run or the event leaves the window.
- **Claims.** Each event and subscriber pair has a five-minute lease. Only one runner wins a claim. A late result cannot overwrite a newer attempt, but the old handler might still be working when the lease expires. Make effects idempotent with a source-specific constraint or transaction. This is not exactly-once delivery.

## Recover one delivery

Use **Settings → Event log → Needs attention**. Check the destination for an existing effect before retrying. Owners and admins have both `audit:read` and `audit:retry` by default. Reading the log alone does not authorize a retry. The [server action](../../apps/starter/src/app/actions/events.ts) verifies the active business and permissions, then records the operator, event, subscriber, attempt and completed or failed outcome in the audit log.

`retryDeliveryNow(orgId, eventId, subscriber, expectedAttempts)` immediately runs only the registered connection on the reviewed delivery, even after 14 days. It accepts exhausted failures, due failures and expired leases. It never creates a missing delivery or drains the queue. Pass the displayed attempt count to reject stale clicks.

- `done`: the handler returned successfully. Check the destination; an idempotent handler may have found the work already complete.
- `failed`: inspect the new error. A manual failure remains available for review without scheduling another automatic attempt.
- `stale`: refresh the log. The delivery is not eligible, belongs to another business, or another attempt has taken over.
- `disabled` or `unavailable`: check the current feature policy or registration and reconcile the source and destination. Do not recreate the transaction.

The compatibility helper `retryDelivery()` returns whether an attempt ran, **not** whether it succeeded. See the [recovery tests](../../tests/integration/event-recovery.test.ts).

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
