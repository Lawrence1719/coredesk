# Production

Making things: recipes (bills of materials), work orders, material planning that feeds Purchasing, and what each product really costs. Use **Settings → Features** for module, material and costing options. For new work orders, **Production → Production setup** controls independent release review, sequential job cards, material tracking, final inspection and machine scheduling.

## Optional shop floor

Basic (default) needs no station, reviewer or timer. Standard starts with cards; Advanced starts with cards and review. Machine bookings require cards; final inspection requires material tracking. Publish stations against each recipe version and location. A draft keeps its settings; applying a newer route to a draft invalidates review. The requester cannot approve. Release creates the cards; dispatchers assign them and operators hand off partial quantities. Without inspection, the output report posts finished goods. Time segments do not post payroll.

Apply [migration 0048](../db/drizzle/0048_shop_floor.sql), [0049](../db/drizzle/0049_material_control.sql), [0050](../db/drizzle/0050_production_quality.sql) and [0051](../db/drizzle/0051_production_equipment.sql) in order before deploying the updated app. See the [manual](../../docs/manual/index.html#production), [worked example](../../docs/design/2026-12-25-production-workflows.md) and [integration tests](../../tests/integration/shop-floor.test.ts).

## Machine scheduling and maintenance

Enable **Require machine bookings** on new routed orders. Managers register equipment by station. Schedulers publish dated shifts and confirm the earliest feasible finish for each card. The [scheduler](src/equipment.ts) applies setup once per booking and scales recipe minutes to remaining units, rounded up to at least one minute. Times and due-date comparisons use UTC. Suggestions are not reservations. The server rechecks the plan when booking; PostgreSQL excludes concurrent overlapping use. A breakdown stops time without crediting units and releases affected and later bookings. Maintenance clearance requires a resolution, not an automatic restart. See the [operator example](../../docs/design/2026-12-25-production-workflows.md#current-workflow--machine-capacity-and-maintenance) and [tests](../../tests/integration/equipment.test.ts).

## Final inspection

**Require final inspection** pins one written standard for new orders and turns on material tracking. Report once into held output. An inspector other than the reporter or repairer records findings and splits quantities into pass, rework or reject. Repaired units return to inspection. Repair minutes add labor only when costing includes it. Disposal recognizes scrap; only a receipt against a pass moves finished stock and emits the output event. The order stays open until explicitly closed; closing short requires a reason. Resolution is quantity based, not serial or lot tracking.

The [quality queue](src/quality.ts) uses site access and separate inspect, work, dispose and receive permissions. Concurrent decisions lock the order, check the source revision and allocate from its remaining quantity and cost. See [integration scenarios](../../tests/integration/quality.test.ts) and [database checks](../../tests/sql/quality.sql).

## Material control

**Track materials & WIP** starts off and is independent of the preset. Existing drafts keep their settings. On released tracked orders, reserve only unmet requirements at the order site. Inventory protects held quantities at the common stock writer. Issue spends this order’s hold first. Reports allocate from the oldest outstanding issues at their original value, including scrap. Return unused quantities to their original site against a specific issue; the final slice takes any rounding remainder. Returning does not update the product’s current cost. Release holds and return unused inputs before closing. See [material tests](../../tests/integration/material-control.test.ts) and [database checks](../../tests/sql/material-control.sql).

**Materials & WIP** separates active tracked balances from the read-only due-date preview. The latter nets authorized site stock and on-time supply once across dated demand. Active subrecipes expand remaining made shortages; preferred supplier lead times inform order-by dates. Never sum repeated free site balances. The existing company-wide Planning screen still owns request creation.

## Recipes

A recipe says what goes into one batch of a product (materials, with a scrap allowance) and the work it takes (steps, minutes, labour rate per hour). Saving a change makes a **new version**; one version is active, and work orders keep the version they were made with. A product can't be in its own recipe at any depth (checked on save). Adding a recipe marks the product as made.

**Cost rollup:** what one unit costs to make, from the active recipe. Made materials roll up from their own recipes; bought ones use their current cost. Labour and overhead count as the business's costing level says.

## Work orders

1. **Plan.** A work order copies the recipe's materials (for the whole quantity, scrap included) and planned labour. Drafts can change quantity, place and date.
2. **Release.** Ready to make. Optionally asks Purchasing for what's short.
3. **Use materials.** Either automatically when output is reported (backflush), or by taking them from stock first (manual). All or nothing: if anything is short, nothing moves.
4. **Report output without inspection.** Good units and scrap. Good units go into stock at what they cost: materials (backflushed, or a fair share of what was issued), plus labour (actual minutes, or the recipe's) and overhead. The product's cost can follow the last batch.
5. **Finish.** Complete when everything's made, or finish early. On tracked orders, reconcile remaining materials first. Cancel only before starting work.

### Partial batches and scrap

Use the same currency for the output and its materials. There is no currency conversion. If a price changes to a different currency, correct the product before posting. A missing cost rollup is not a zero cost.

- **Manual:** issue enough of every component for the good units **and** scrap. The form checks the previously issued quantities under the order lock. If another operator issued stock, refresh and review the new balance. Use **Take extra** only for additional material.
- **Automatic:** reporting output deducts the cumulative recipe requirement less what has already been issued, even after switching from manual. For a 3-unit order needing 1 kg, reporting units separately consumes 0.334, 0.333 and 0.333 kg.
- **Example:** a 10-loaf order needs 5 kg flour. Reporting 8 good and 2 scrapped uses 5 kg and adds 8 loaves. Planning now calls for 1 kg more for the last 2 loaves. It does not buy it automatically just because you reported scrap.
- Issued cost is allocated to output as materials are consumed. On untracked orders the final report absorbs any remaining issued cost. Tracked orders keep unused issue cost in WIP until the material is used or returned. **Finish early** does not return unused materials or revalue previous batches. Review any unassigned cost and reconcile physical stock before closing.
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
- Each report and each quality receipt is atomic with its own stock movements.
- Completed and cancelled work orders are final, only drafts can be deleted, and output records are append-only (triggers).
- One live work order per customer order line (unique index). One active recipe version per product (unique index).

## Events

`work_order.released`, `work_order.completed`; listens to `stock.low` and `order.confirmed` (now emitted by Orders).

## Setup

`pnpm --filter @templates/db db:migrate` creates the tables. It needs Inventory, Orders, Purchasing, Business features, Business events and Audit.

## Performance and time review

[Performance](src/performance.ts) selects released orders by inclusive UTC release date, location, product, order and currency. Each statement covers the order to date. A release snapshot is not the current recipe rollup. No estimate is invented for older releases. See the [worked reconciliation and operator guide](../../docs/design/2026-12-25-production-workflows.md#current-workflow--cost-and-time-review).

A dispatcher can request independent time review at synchronized handoffs. The new grants are production cost review and time approval. Neither requires HR. HR comparison requires separate HR read permission. [Migration 0052](../db/drizzle/0052_production_cost.sql) enforces immutable estimates and approved batch boundaries. [Integration scenarios](../../tests/integration/production-cost.test.ts) cover site restrictions, timer invalidation, fallback, retries and attendance. No HR, payroll or accounting writes.
