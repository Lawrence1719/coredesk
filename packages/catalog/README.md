# Shared catalog

Inventory and POS share [validation](./src/definitions.ts) for SKU, name, category, barcode, unit, currency and price. The [server API](./src/index.ts) stores untracked goods and services in the organization's catalog without importing Inventory or POS. Tenant identity must come from the authenticated context.

- In the starter, a POS manager can add items in **Point of sale → Setup**. The server chooses the till currency. A cashier can select an item but cannot change its shelf price through checkout.
- A tracked line keeps its original product ID. An untracked line carries a catalog item ID instead. A custom line has neither. The till rejects a line with both references and re-reads prices by organization. Only a tracked line can lead to a stock return.
- Leave SKU blank or omit it on create for automatic numbering. The [shared allocator](../db/drizzle/0054_automatic_references.sql) protects SKUs and barcodes together across Inventory and POS within each business. Case and surrounding spaces do not distinguish labels. Existing labels stay reserved after correction or deletion. When a scan matches more than one item the cashier must choose one; conversion requires an explicit opening count.

Existing full-suite deployments need [migration 0038](../db/drizzle/0038_standalone_catalog.sql) before the updated starter. It adds a table, a nullable sale-line reference and an optional register location. It does not rewrite old prices, product IDs, stock movements or receipts. For fresh package-only checks see [the standalone instructions](../core/README.md#clean-package-checks).

## Start tracking a good

After [migration 0039](../db/drizzle/0039_retail_workflows.sql), enable Inventory and POS, create a stock location, and close open shifts. In **POS → Register setup → Start stock tracking**, select an untracked good and location, enter a verified count (zero is valid) and cost per unit, then confirm. This needs POS management and both inventory management and adjustment rights.

The [host bridge](../../apps/starter/src/lib/track-catalog.ts) creates the product with the same UUID, copies its sale details, records the opening level and movement, and retires the non-stock entry in one transaction. A service, conflicting SKU, archived location, stale till entry or repeated conversion is rejected. Previously sold units are not issued retrospectively. Refunds of older receipts never add stock. There is no reverse conversion.

## Manage a live catalog

In **POS → Item catalog**, managers can search the current till currency by name, SKU, barcode or category, sort by price and filter active or archived items. Select the item name for its details and custom fields. Use **Edit** to change the name, price, barcode, category or description. Price changes require confirmation. SKU, unit, currency and kind stay fixed so old receipts still describe the same item. Archive instead of deleting; archived codes remain reserved. Restore brings the item back at the saved price. Tracked products are managed in Inventory instead.

For another host, use [catalogPage and changeCatalogItem](./src/index.ts) after authorizing the current business, POS management and currency. Send the row version back unmodified. A second editor must reload after another update, archive or conversion. A successful update and its audit entry commit together.
