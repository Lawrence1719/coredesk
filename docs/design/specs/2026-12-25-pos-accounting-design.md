# POS sales, inventory cost and gross profit

25 December 2026 · Phase 2 · Implemented locally as an extension to [D13 and D15](../OVERVIEW.md) · Not a production accounting rollout

## Problem and goal

The [checkout service](../../../packages/pos/src/service.ts) takes payment, issues tracked stock and writes a [cash entry](../../../packages/ledger/README.md). The [sale line](../../../packages/db/src/schema/pos.ts) records prices, discounts and tax but not historical cost. A later delivery can change the [product cost](../../../packages/inventory/src/service.ts). Recalculating old profit with today's cost would rewrite history.

**One sale should tell the same story in POS, Inventory, Finance, Purchasing and Desk.** Keep POS alone and POS + Inventory usable without a chart of accounts. Do not treat a stock issue as a second cash payment.

## Reconciliation example

The [checkout integration test](../../../tests/integration/pos-sale-flow.test.ts) exercises the actual [event subscribers](../../../apps/starter/src/lib/events.ts) and dashboard loader with a local test organization. It explicitly drains pending events rather than testing the hosting scheduler.

| Five bags on hand; reorder at three            | Verified today                                                           | Verified journal result                   |
| ---------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------- |
| Sell two at $5 each, no tax, $3 unit cost      | Three left; $10 cash net of change; one draft for ten, no purchase order | $10 net sales − $6 cost = $4 gross profit |
| Retry the same checkout and drain events again | No duplicate movement, cash or request                                   | No duplicate journal                      |
| Refund and restock one bag                     | Four left; $5 net cash                                                   | $5 net sales − $3 cost = $2 gross profit  |

[Purchasing](../../../packages/purchasing/src/requests.ts) checks the current balance, open requests and open orders. Retain the existing switches, review and approval process. The current low-stock notification is scheduled after the sale commits; it is not part of the journal transaction.

## Decisions

- **D1:** Optional POS journal, off by default. Enable per organization for new receipts only. Never infer historic costs from today's catalog. Keep cash flow separate. Other modules must not require this package.
- **D2:** Snapshot the matching-currency product cost under the checkout lock. This is a recorded-cost estimate, not FIFO or weighted-average valuation. A zero default is ambiguous: flag missing costs, show incomplete coverage and withhold affected profit rather than implying free stock. No assigned inventory cost for services or custom lines. Show the scope as tracked goods, not business-wide profit.
- **D3:** Reverse net sales and tax on a refund. Reverse cost at the original snapshot only for goods physically restocked. A refund without restock leaves the cost recognized. Never edit the original journal.
- **D4:** Show a separate POS performance section in Desk and Finance to authorized finance readers only. Keep scoped staff out of organization totals. Use business-local posting days, separate currencies and no automatic supplier orders.

## Data and rules

The [journal schema](../../../packages/db/src/schema/pos.ts) uses a header keyed by organization, source kind and source ID, with currency and posting time. Journal lines carry the original sale line, account, debit or credit in minor units and any cost snapshot or missing-cost marker. Keep financial fields out of cashier receipt payloads. Use additive migrations and the existing organization boundary.

1. **Exactly once:** composite foreign keys bind a posting to its own organization's sale or refund. Unique source key rejects duplicate journals. A retry returns the original result.
2. **Balanced:** a single posting function in the sale/refund transaction derives amounts from persisted lines and payments; reject mismatched currency, unequal debits and credits or invalid signs. Debit cash/card clearing net of change, credit discounted sales excluding tax and credit tax payable. Debit cost of goods sold and credit inventory for known tracked costs. Unknown costs have explicit coverage markers, not fabricated postings.
3. **Immutable:** database guards reject edits and deletes. Allocate partial refunds cumulatively in integer minor units, accounting for thousandths of a unit; the final portion absorbs rounding. Never reverse more than sold or restocked. A pending or rejected refund creates no entries.
4. **Isolated:** only the server posting path may write. Finance reads require organization membership, enabled reporting and explicit financial read access; enforce the same rule on exports. No cross-organization references or mixed currency totals.
5. **Reversible activation:** keep source links on disable. Never silently post into a disabled module. Flag refunds of pre-activation sales or refunds during disabled periods for reconciliation, without inventing a cost or blocking a valid operational refund.

## Service and screens

- [Migration 0045](../../../packages/db/drizzle/0045_pos_journal.sql) installs deferred PostgreSQL triggers on sale and refund insertion. The posting function reads the complete receipt under the transaction’s locks. Debits are positive and credits are negative. A balance or currency failure aborts the transaction. The activation trigger records the first eligible date. There is no public posting endpoint.
- The [server report](../../../apps/starter/src/lib/pos-performance.ts) derives the organization from the session and checks POS, journal activation, receipt access, finance read permission and site scope. [CSV and Excel](../../../apps/starter/src/app/\(app\)/dashboard/pos-performance/export/route.ts) use that same projection. The database is accessed through the trusted application server, not browser connections.
- In Desk and Finance, distinguish cash from gross profit. Show the first eligible date, loading state, no sales, incomplete costs with review links, or an error with retry. Stack totals on narrow screens. Refresh on reload after posting; live push is not assumed.

## Verification

- [SQL assertions](../../../tests/integration/pos-journal-rules.sql) run in a rolled-back transaction in the [journal suite](../../../tests/integration/pos-journal.test.ts). They allow balanced local postings; reject cross-organization references, duplicate sources, unbalanced journals, unauthorized writes and mutation of history. Currency mismatches also abort the sale.
- The [checkout example](../../../tests/integration/pos-sale-flow.test.ts), [journal suite](../../../tests/integration/pos-journal.test.ts) and [reviewed returns](../../../tests/integration/retail.test.ts) cover later cost changes, fractional quantities, discounts, inclusive/exclusive tax, split tender, concurrent retries, mixed baskets, failed checkout, missing cost, approval, non-restocked returns and disabled modules. Cashiers cannot see journal cost through the report, export or sale payload.
- Browser: checked the dashboard and Finance at 375 px and desktop with an isolated shop. An owner saw $2 profit after the return; a member could open the receipt but not the report or download. Pausing hid the report and blocked Excel downloads. Resuming restored the figures.
- The [POS-only pilot](../../../tests/scripts/verify-pos.mjs) posts a service sale and refund without an Inventory table. Opening balances, formal valuation, period close, tax filing and a complete general ledger are outside this first slice; see [the accounting boundary](../2026-12-24-erp-comparison.md).

## Release

Apply the additive migration before deploying the app. Keep the switch off until the business is ready, then use **Settings → Features → POS accounting**. Confirm costs, business time zone and authorized readers before the first checkout. Pause posting using the same switch; do not drop history or replay old receipts. No production database or hosted app was changed by local verification.
