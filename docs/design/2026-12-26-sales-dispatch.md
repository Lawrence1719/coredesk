# Sales dispatch · Can one location supply the order?

26 December 2026 · Implemented locally · [Operator instructions](../manual/index.html#orders) · [Verification](VERIFICATION.md#sales-dispatch-and-migration-checks)

**Confirmation is a customer commitment, not a stock reservation.** Check the saved order before promising pickup. Only fulfillment issues stock. Creating an invoice or collecting payment does not issue it again.

## Sales → dispatcher → stock clerk → billing

1. **Sales** saves two lines of 1.5 plates each, plus freight. The planned source is Workshop. Confirming may draft made-to-order work if configured; it does not make output available. Save edits before checking dispatch.
2. **Dispatcher** opens **Sales → Orders** and checks **Ship from** beside **Fulfill**. The check combines the two plate lines even if the prices differ. Freight needs no stock. Only active sites within the dispatcher’s assignment are offered. The preview requires stock read and movement access; fulfillment also requires the order fulfillment right.
3. **Stock clerk** checks the [workshop’s material commitment](2026-12-25-production-workflows.md#current-workflow--reserve-issue-and-return). The ten held plates are still physically present. They cannot cover the customer order. Do not release that hold or record a manual issue. Receive three at Depot, then have the dispatcher select **Refresh stock**.
4. **Dispatcher** selects **Depot · Ready**, confirms **Fulfill** and checks the recorded source and order activity. This overrides the planned source for the shipment. Inventory records one issue of three plates against the order number.
5. **Billing** checks for an existing invoice before creating a draft. Sending and collecting are separate actions. A linked invoice can precede fulfillment; payment is not evidence of dispatch.

| Point in the handoff           | Workshop: on hand / held / free | Depot: on hand / held / free | What can ship?                                    |
| ------------------------------ | ------------------------------- | ---------------------------- | ------------------------------------------------- |
| Before replenishment           | 12 / 10 / 2                     | 0 / 0 / 0                    | Neither site. Workshop is short one, Depot three. |
| After receiving three at Depot | 12 / 10 / 2                     | 3 / 0 / 3                    | Depot can fill the whole order.                   |
| After fulfillment              | 12 / 10 / 2                     | 0 / 0 / 0                    | Order fulfilled. No second shipment.              |

**If the plan changes:** Ready is a snapshot. Another sale or a new material hold can use free stock. Fulfillment locks and checks again; if any line is short, nothing ships. Refresh and choose another authorized location or arrange replenishment. If the order itself changed, review the revised order before confirming. If Inventory is disabled, stock products cannot ship.

**Not included:** sales reservations, partial dispatch, splitting a shipment across sites, automatic transfers and automatic billing. The [distribution milestone](OVERVIEW.md#stage-4--prove-reuse-beyond-retail-then-expand) for reserving ten and shipping six remains open.
