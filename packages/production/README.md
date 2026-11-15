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

## Planning

What open work orders still need, against stock on hand, open purchase orders, and other work orders making the same thing. From the shortages: one click sends Purchasing a request for bought materials (through approvals), another plans draft work orders for made parts.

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
