# Production

Making things: recipes (bills of materials), work orders, material planning that feeds Purchasing, and what each product really costs. Every way of working is a switch in **Settings → Features**.

## Recipes

A recipe says what goes into one batch of a product (materials, with a scrap allowance) and the work it takes (steps, minutes, labour rate per hour). Saving a change makes a **new version**; one version is active, and work orders keep the version they were made with. A product can't be in its own recipe at any depth (checked on save). Adding a recipe marks the product as made.

**Cost rollup:** what one unit costs to make, from the active recipe. Made materials roll up from their own recipes; bought ones use their current cost. Labour and overhead count as the business's costing level says.

## Work orders

1. **Plan.** A work order copies the recipe's materials (for the whole quantity, scrap included) and planned labour. Drafts can change quantity, place and date.
2. **Release.** Ready to make. Optionally asks Purchasing for what's short.
3. **Use materials.** Either automatically when output is reported (backflush), or by taking them from stock first (manual). All or nothing: if anything is short, nothing moves.
4. **Report output.** Good units and scrap. Good units go into stock at what they cost: materials (backflushed, or a fair share of what was issued), plus labour (actual minutes, or the recipe's) and overhead. The product's cost can follow the last batch.
5. **Finish.** Complete when everything's made, or finish early. Cancel only while nothing has been used.

### Partial batches and scrap

Use the same currency for the output and its materials. There is no currency conversion. If a price changes to a different currency, correct the product before posting. A missing cost rollup is not a zero cost.

- **Manual:** issue enough of every component for the good units **and** scrap. The form checks the previously issued quantities under the order lock. If another operator issued stock, refresh and review the new balance. Use **Take extra** only for additional material.
- **Automatic:** reporting output deducts the cumulative recipe requirement less what has already been issued, even after switching from manual. For a 3-unit order needing 1 kg, reporting units separately consumes 0.334, 0.333 and 0.333 kg.
- **Example:** a 10-loaf order needs 5 kg flour. Reporting 8 good and 2 scrapped uses 5 kg and adds 8 loaves. Planning now calls for 1 kg more for the last 2 loaves. It does not buy it automatically just because you reported scrap.
- Issued cost is allocated to output as materials are consumed. The final report absorbs any remaining issued cost. **Finish early** does not return unused materials or revalue previous batches. Review any unassigned cost and reconcile physical stock before closing.
- The operator needs production completion rights and access to move stock at the work order location. Shortages leave the entire report unposted.

## Planning

**Production → Planning** includes all open work orders, including drafts. **Short** is remaining demand less stock on hand, quantities still due on open purchase orders, and unfinished output of other work orders. **Requested** counts draft, submitted and approved request lines not yet converted to orders. These are not incoming stock. **To request** is the positive difference for bought materials.

For example, if you need 200 kg, have 100 kg and already requested 50 kg, the shortage is 100 kg but the next request is only 50 kg. **Request missing materials** submits that difference through the normal approval rules. Repeating it adds nothing unless demand or coverage changes. Cancelling a request frees its quantity for planning. Planning made parts creates draft work orders instead.

Automatic requests on release use only components on the released work order. They share stock with other released and in-progress work, excluding draft demand. Planning is business-wide; it does not reserve stock or transfer it between locations.

## Make to stock, make to order

- **Made ahead** products at their reorder point get a draft work order for the suggested quantity, unless one is open.
- **Made to order** products get a draft work order per line when a customer order is confirmed (one per line, even if it runs twice).

## Choices per business

| Setting                                    | Options                                                              |
| ------------------------------------------ | -------------------------------------------------------------------- |
| Materials are used                         | automatically on output (backflush) / when taken from stock (manual) |
| A made product costs                       | materials / + labour / + labour and overhead (percent)               |
| Update the product's cost after each batch | on / off                                                             |
| Over-production allowed                    | 0–100%                                                               |
| Make ahead automatically                   | on / off                                                             |
| Make to order                              | on / off                                                             |
| Ask for short materials on release         | on / off                                                             |

## Guarantees

- Reporting output locks the work order: racing reports can't make more than allowed, and the same idempotency key records one report.
- Materials, output and costs move in one transaction with the stock ledger.
- Completed and cancelled work orders are final, only drafts can be deleted, and output records are append-only (triggers).
- One live work order per customer order line (unique index). One active recipe version per product (unique index).

## Events

`work_order.released`, `work_order.completed`; listens to `stock.low` and `order.confirmed` (now emitted by Orders).

## Setup

`pnpm --filter @templates/db db:migrate` creates the tables. It needs Inventory, Orders, Purchasing, Business features, Business events and Audit.
