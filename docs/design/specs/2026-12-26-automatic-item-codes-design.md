# Automatic item codes · Inventory and POS

26 December 2026 · **Implemented locally · migration 0054** · [System overview](../OVERVIEW.md#boundaries-and-records) · [Current operator guide](../../manual/index.html#inventory)

This is the first rollout of [automatic references across all 17 modules](2026-12-26-automatic-numbering-design.md). The decisions below apply to items only.

## Problem and goal

Staff should be able to save a coffee bag without inventing a code. Someone bringing an existing label such as `BEAN-001` should not have to relabel stock. A cashier should find exactly the intended item when scanning a newly generated SKU.

| Identifier           | Example              | What CoreDesk should do                                                          |
| -------------------- | -------------------- | -------------------------------------------------------------------------------- |
| Internal UUID        | Not entered by staff | Keep the existing automatic key for links and history.                           |
| SKU                  | `SKU-000001`         | Assign on save unless an existing code is supplied. Show it on the saved record. |
| Manufacturer barcode | `000459`             | Keep optional and preserve leading zeroes. Never invent a manufacturer code.     |
| Supplier item code   | `BAG-24`             | Keep on the supplier relationship, not as a replacement for the business’s SKU.  |

## Before implementation

- [Inventory products](../../../packages/db/src/schema/inventory.ts) and [POS catalog items](../../../packages/db/src/schema/catalog.ts) already default to random UUIDs. Each table enforces case-insensitive SKU uniqueness per organization, but those indexes do not cover each other. [Shared validation](../../../packages/catalog/src/definitions.ts) requires a SKU. [Inventory](../../../packages/inventory/src/service.ts) allows product edits; ordinary POS edits exclude SKU.
- [POS scans](../../../apps/starter/src/components/pos-till.tsx) compare both SKU and barcode. Multiple matches require selection. [Starting stock tracking](../../../apps/starter/src/lib/track-catalog.ts) copies the same UUID and SKU into Inventory. The two rows represent one item, not a duplicate.
- [Business setup](../../../apps/starter/src/components/setup-wizard.tsx), [product creation and Quick Create](../../../apps/starter/src/components/inventory.tsx), [POS creation](../../../apps/starter/src/components/pos.tsx) and [spreadsheet templates](../../../apps/starter/src/lib/spreadsheet.ts) all need consistent behavior. [Import](../../../apps/starter/src/lib/spreadsheet-import.ts) inserts rows directly and currently checks one destination at a time.
- Read-only development check on 26 December: 144 products, no POS catalog rows, no existing SKUs matching `SKU-` plus digits. No duplicate trimmed, case-insensitive SKU/barcode values across distinct item IDs within a business. This is not a hosted audit.

## Decisions

| ID  | Recommendation                                                                                                                                                                                | Why                                                                                        | Status  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------- |
| D1  | Automatic on create, with an existing SKU for businesses bringing labels.                                                                                                                     | No required typing; no relabeling existing stock.                                          | ADOPTED |
| D2  | One sequence per business, shared across locations, tracked goods, untracked goods and POS services. Start at `SKU-000001`, minimum six digits, no annual reset.                              | Moving locations, changing category or starting tracking must not change identity.         | ADOPTED |
| D3  | Preserve all existing records. Do not regenerate on edit, rename, archive, restore or conversion. Retain current explicit Inventory corrections with an audit trail; retire the previous SKU. | Old labels must not point to another item. Avoid silently removing an existing capability. | ADOPTED |
| D4  | Protect new codes against both SKU and barcode collisions. Report legacy conflicts without renumbering or hiding items.                                                                       | The till searches both fields.                                                             | ADOPTED |
| D5  | Do not generate external identifiers or change document numbering.                                                                                                                            | Receipts, invoices, purchase orders and work orders have separate lifecycles.              | ADOPTED |

## Business workflow

1. **Owner or clerk:** Enter the name, unit, price and other required product details. SKU reads **Automatic on save**. Type an existing SKU into that same field to keep a label. Focus the barcode field before scanning a manufacturer code. Opening or cancelling does not allocate a number.
2. **CoreDesk:** Recheck business, module and creation rights. Save the item, its code and custom fields together. Show **Product saved · SKU-000001** and a copy action on the detail screen. If a supplied code conflicts, keep the form and offer a different code or automatic assignment. Never silently replace a supplied code.
3. **Cashier:** Search or scan the SKU or existing barcode. Both find the same item. Existing ambiguous scans still require a choice, never an automatic sale.
4. **Stock clerk:** When tracking begins for a POS good, keep its UUID, SKU and receipt history. Record only the opening count. Services remain untracked.
5. **Importer:** Preview blank SKUs as **Automatic on import**. Preserve explicit values as text. On commit, validate all supplied codes first, allocate blanks in source order, and return source row → assigned SKU. A bad row rolls back the batch. Retrying the same submission returns the same mapping; a new upload is a new request, not an automatic update by name.

**Example:** An existing barcode is `SKU-000001`. Two clerks save a coffee bag and gift wrapping at once. The new items get `SKU-000002` and `SKU-000003` in commit order. An imported `0012` remains `0012`. A different business can independently issue `SKU-000001`.

## Implementation boundaries

- **Data:** Add a per-organization counter and shared code registry in the catalog foundation. Key claims by organization and normalized code, linked to the logical item UUID. Distinguish SKU and barcode ownership, including same-item overlap. Seed existing claims without modifying source rows; flag ambiguous historical codes as unavailable. Keep the existing per-table indexes. Include only the relevant table hooks in [standalone installs](../../../packages/db/pilot-schema.mjs).
- **Database rules:** A single transactional allocator locks the business counter, skips occupied and retired codes, and claims the chosen value atomically. Follow the [order counter](../../../packages/orders/src/service.ts), not row counts or a browser-generated number. Manual creates, barcode changes and bulk writes use the same conflict guard. Only the established tracking transition may share identity across tables. Never expose another business’s records in an error. No promise of gapless numbers.
- **Write paths:** Treat omitted or blank SKU as automatic only on create. Preserve existing manual validation and reject blank edits. A stable request key per create or import distinguishes retries from new submissions. Reusing a key with different input must fail. Preview and failed submissions leave no claims. No public number-reservation endpoint.
- **Rollout:** Additive migration, preflight for collisions, rehearsal on disposable data, then staging before production. Keep old manual-entry clients working. Turning off automatic entry must preserve already issued codes and their ownership.

## Stages and acceptance checks

1. **Identity and allocation.** Done when direct SQL and concurrent integration tests prove distinct codes within a business, independence between businesses, safe manual collisions, retry safety, rollback and preservation of old records. Run Inventory-only, POS-only and combined pilots.
2. **Every creation screen.** Done when setup, Quick Create, Inventory and POS can save without an SKU, accept an existing code, and show the saved code at 375 px and desktop. Verify editing, archiving, restoring, scanning and conversion with [retail](../../../tests/integration/retail.test.ts) and [inventory](../../../tests/integration/inventory.test.ts) scenarios.
3. **Imports and documentation.** Done when [spreadsheet tests](../../../tests/integration/spreadsheet.test.ts) cover mixed manual/automatic rows, leading zeroes, preview, conflicting rows, retries and exported mappings. Update the operator manual, in-app Workflow map, setup hints and verification report alongside each shipped stage.

## Related work

1. **Internal shelf labels** that print the saved SKU as a scannable barcode, without overwriting a manufacturer barcode.
2. **Contact references** such as `CON-000001`. A [single contact](../../../packages/db/src/schema/crm.ts) can be both customer and supplier, so adding a role should not generate a second identity.
3. **Employee numbers** such as `EMP-000001` for attendance and payroll lookup, separate from [app accounts](../../../packages/db/src/schema/hr.ts). Never use a predictable number as an authentication credential.

Contact and employee references are covered by the platform rollout. Shelf label printing remains separate. Keep existing [sales order](../../../packages/db/src/schema/orders.ts), [purchase](../../../packages/db/src/schema/purchasing.ts), [invoice](../../../packages/db/src/schema/invoicing.ts), [receipt](../../../packages/db/src/schema/pos.ts) and [work order](../../../packages/db/src/schema/production.ts) sequences. Do not replace private links, membership card tokens or retry keys with readable record numbers.
