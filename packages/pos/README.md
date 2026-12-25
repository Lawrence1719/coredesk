# Point of sale

A counter till for shops and cafés: scan or tap products, take cash, card or split payments, print receipts, refund, and balance the drawer at the end of each shift. Tracked sales use the register's stock location. Untracked goods and services work without Inventory.

## Features

- **Registers** with an optional stock location; choose **No stock tracking** for a service counter
- **Till screen**: barcode or SKU scan (Enter adds it), search, categories, on-hand counts, custom items, per-line discounts, walk-in or CRM customer
- **Payments**: cash with quick amounts and change, card or other with a reference, and split payments
- **Receipts**: an 80 mm-friendly page with your header and footer, ready to print
- **Refunds**: part or all of a sale, cash or card, from any register with an open shift, optionally putting items back in stock
- **Shifts**: open with a float, record cash in and out, close with a blind count. The report shows takings by tender, refunds, the drawer breakdown, and how much was short or over
- **Today**: net sales, number of sales, average sale, refunds, takings by tender and best sellers, grouped by day in your time zone
- **Settings**: currency, tax rate (included in shelf prices or added on top), the largest discount a cashier can give, receipt prefix, header and footer
- **Notifications**: owners and admins hear when a drawer closes short or over (`pos.cash_variance`)

## Integrity and security

| Risk                                | Defense                                                                                                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Charging twice                      | The till sends one random key per sale; a retry or double tap returns the first sale. Tests send the same key 5 times at once: one sale               |
| Tampered prices                     | Product lines are priced from the catalog on the server; any price the browser sends for them is ignored                                              |
| Selling stock you don't have        | Stock is issued in the same transaction under row locks; 5 buyers for the last 3 items get exactly 3 sales, and a short sale saves nothing            |
| Rewriting the till                  | Triggers refuse edits and deletes on sales, lines, payments and refunds; only refunded amounts can grow, up to what was sold. Closed shifts are final |
| Slipping a sale into a closed shift | A trigger refuses any sale, refund or cash movement on a shift that isn't open, and the close locks the shift row so nothing lands mid-count          |
| Over-refunding                      | Refunds lock the sale; quantities can't exceed what's left; the last refund of a line returns exactly what's left, so totals always reconcile         |
| Cash that isn't there               | Cash refunds and cash out can't exceed what the drawer should hold                                                                                    |
| Discounts                           | Above the settings limit only with `pos: manage`                                                                                                      |
| Other organizations' data           | Every query filters by the session's org; registers, shifts, sales, lines and refunds use composite `(…, org_id)` foreign keys                        |

Money is integer cents with exact rounding: tax is rounded once per line, so the receipt always adds up.

## Permissions

`pos: ["read", "sell", "refund", "manage"]`. Members sell and run their shift by default. Check the actual role, discount limit and any [site assignments](../../docs/manual/index.html#sites). For a reviewed refund, requesting, deciding and [completing](../../docs/manual/index.html#refunds) are separate actions.

## Use the pieces

```ts
import { computeCart, settlePayments } from "@templates/pos/definitions" // browser-safe
import { checkout, openShift, refundSale } from "@templates/pos" // server

await openShift(ctx, registerId, { openingFloat: "100" })
const { sale, changeCents } = await checkout(ctx, {
  registerId,
  clientKey: crypto.randomUUID(),
  lines: [{ productId, quantity: "2" }],
  payments: [{ tender: "cash", amount: "20" }],
})
```

## Connections

- Sales and refunds post to the **money ledger** in the same transaction.
- **Memberships:** club members get their plan's till discount automatically (the better of that and any staff discount).
- **Staff & HR:** turn on _Only people clocked in can use the till_ in setup to require an open time entry.
- **Inventory:** a refund that restocks closes the product's reorder task once stock is back above its reorder point.

## Make it yours

- **Card terminals**: replace the "card" tender with a call to your terminal's SDK and store its transaction ID as the reference.
- **Offline mode**: queue sales in IndexedDB with their keys and send them when the connection returns; the key makes resending safe.
- **Loyalty**: link sales to CRM customers (already supported) and add points per sale.
- **Invoices for businesses**: create a paid invoice from a sale with the Invoicing module.
- **Barcode labels**: print the product barcode field from Inventory.

## Setup

`pnpm --filter @templates/db db:migrate` creates the tables and triggers. The starter uses Auth, Audit log and Notifications. POS can run without Inventory, CRM, HR, Tasks, Memberships or Invoicing. Use [the catalog](../catalog) for non-stock items. A host selling tracked products must install the stock connector, as in [the starter](../../apps/starter/src/lib/retail.ts). Checkout refuses tracked lines without the connector or a location. See [isolated workflows](../core).

## Optional POS accounting

After migration 0045, enable **Settings → Features → POS accounting** to post new receipts and returns. This is off by default. The [journal](../../docs/design/specs/2026-12-25-pos-accounting-design.md) records tender, net sales, tax and tracked costs without adding a second cash entry. Refunds reverse costs only on restock. Services have no stock cost. Missing costs or skipped transactions withhold tracked profit. See the [Finance guide](../../docs/manual/index.html#finance) for access, examples and downloads.

## Price changes during a sale

The [starter till](../../apps/starter/src/components/pos-till.tsx) sends `expectedPriceCents` on each referenced item, plus `expectedTotalCents` and `expectedCurrency` for the basket. These optional checks let other hosts protect the amount shown to the cashier. [Checkout](./src/service.ts) still calculates prices and totals on the server, checks active items under lock before committing, and returns the original sale on a successful retry.

If the price has changed, choose **Refresh till**, review each new price with the customer and select **Use** beside the affected item. Remove unavailable items. The basket keeps its quantities and discounts; review the payment again. When a barcode matches multiple items, choose the correct SKU and stock type before charging. See [catalog management](../catalog/README.md#manage-a-live-catalog).
