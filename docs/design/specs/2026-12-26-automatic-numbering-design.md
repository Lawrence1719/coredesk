# Automatic references across CoreDesk

26 December 2026 · **Implemented · migration 0054** · [System overview](../OVERVIEW.md) · [Item codes in detail](2026-12-26-automatic-item-codes-design.md)

[Operator workflow and verification](../2026-12-26-automatic-references.md)

## Goal

Cover all 17 entries in the [module catalog](../../../packages/core/src/modules.ts). Staff should never have to type a UUID or work out the next number. They should be able to read a reference over the phone, search for it and follow the authorized links to related work. SKU is the first example, not the boundary.

CoreDesk already separates record identity from document numbering. For example, [products](../../../packages/db/src/schema/inventory.ts) have automatic UUIDs but [item validation](../../../packages/catalog/src/definitions.ts) previously required a SKU. [Sales orders](../../../packages/orders/src/service.ts) already have automatic numbers; [quotes and invoices](../../../packages/invoicing/src/service.ts) get theirs when sent. The gap is inconsistent staff-facing references, not a need to replace primary keys.

## Decisions

- **D1 · ADOPTED — Keep internal IDs internal.** Preserve UUIDs, other existing keys, foreign keys and URLs. Add a readable reference when staff need to identify a record independently. Lines and history usually show the parent reference and a line, date or event instead.
- **D2 · ADOPTED — One policy, separate counters.** For new series use one counter per business and record type across locations. Two businesses can each have `EMP-000001`. Creating an employee never advances the SKU counter. A shared record keeps one code wherever it appears.
- **D3 · ADOPTED — Format and exceptions.** Recommend a fixed prefix and at least six digits for new series, no annual reset. Start with automatic assignment and an explicit existing-SKU option. Keep other new series automatic. Review any additional legacy-code imports or owner customization separately.
- **D4 · ADOPTED — Keep existing series and issue points.** Preserve configured prefixes, counters, drafts, voids and historical numbers. Do not allocate twice or move working document series into a replacement engine just for consistency.
- **D5 · ADOPTED — Historical coverage.** Start with new records. For existing records missing a proposed reference, preview a separate, repeatable backfill by business and type. Never overwrite an existing code. Leave old records searchable by their current names and references throughout.

## Module coverage

**Keep** means an existing series, shown with its default prefix. **Add** means automatic for new records starting with 0054. **Reuse** means display the linked reference without issuing a second one. Links point to the current data model.

| Module                                                          | Keep or add                                                                                                    | Reuse or protect                                                                         |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [`crm`](../../../packages/db/src/schema/crm.ts)                 | Add contact `CON-` and deal `DEAL-`.                                                                           | A customer who becomes a supplier keeps one contact code.                                |
| [`orders`](../../../packages/db/src/schema/orders.ts)           | Keep sales order `SO-`.                                                                                        | Picking and dispatch show the order and item references.                                 |
| [`purchasing`](../../../packages/db/src/schema/purchasing.ts)   | Keep request `PR-`, order `PO-`, receipt `GR-` and return `RT-`.                                               | Reuse supplier and SKU; retain supplier item references.                                 |
| [`payables`](../../../packages/db/src/schema/payables.ts)       | Keep bill `BL-`, payment `PAY-` and credit `CR-`.                                                              | Preserve the supplier’s actual bill or credit number and bank reference.                 |
| [`production`](../../../packages/db/src/schema/production.ts)   | Keep work order `WO-`; add machine `MCH-` and recipe `BOM-`.                                                   | Show work order and operation on job cards; link source order when present.              |
| [`jobs`](../../../packages/db/src/schema/jobs.ts)               | Keep job `JB-`.                                                                                                | Materials, time and sign-off show the job; billing uses the linked invoice.              |
| [`pos`](../../../packages/db/src/schema/pos.ts)                 | Keep receipt `R-`; add shared item `SKU-` and shift `SHIFT-`.                                                  | Refunds link the original sale. Preserve barcodes and payment references.                |
| [`invoicing`](../../../packages/db/src/schema/invoicing.ts)     | Keep quote `QUO-` and invoice `INV-` on send.                                                                  | Drafts stay unnumbered. Payment references remain separate.                              |
| [`bookings`](../../../packages/db/src/schema/bookings.ts)       | Add booking `BK-`.                                                                                             | Rescheduling keeps the reference. A number cannot replace a private management link.     |
| [`memberships`](../../../packages/db/src/schema/memberships.ts) | Add membership `MEM-`.                                                                                         | Renewals and check-ins reuse it. Replacement cards retain separate, revocable tokens.    |
| [`hr`](../../../packages/db/src/schema/hr.ts)                   | Add employee `EMP-`, leave request `LV-` and [payroll run](../../../packages/db/src/schema/payroll.ts) `RUN-`. | Attendance uses the employee code. Preserve account identity and bank references.        |
| [`inventory`](../../../packages/db/src/schema/inventory.ts)     | Add shared item `SKU-` and location `LOC-`.                                                                    | Movements show item, location and source. Starting tracking does not create another SKU. |
| [`tasks`](../../../packages/db/src/schema/tasks.ts)             | Add task `TSK-` for manual and system-created tasks.                                                           | Link source documents; reopening keeps the code, a new recurrence gets its own.          |
| [`projects`](../../../packages/db/src/schema/tasks.ts)          | Add project `PRJ-`.                                                                                            | Moving a task does not renumber the task or project.                                     |
| [`files`](../../../packages/db/src/schema/files.ts)             | Add `FILE-` for independently managed files.                                                                   | Keep filenames and private storage keys. Show the parent reference on attachments.       |
| [`forms`](../../../packages/db/src/schema/forms.ts)             | Add form `FRM-` and submission `SUB-`.                                                                         | Keep published slugs. A submission number does not grant access to answers.              |
| [`expenses`](../../../packages/db/src/schema/ledger.ts)         | Add expense `EXP-` at submission.                                                                              | Review, posting and reports use the same code. Keep the original receipt.                |

Shared features follow the source record: approval queues, notifications, search, audit views and finance reports show its reference only where permitted. No additional counters for dashboard rows or ledger entries merely to display the source. New modules should declare their series or say which reference they reuse.

## Data and database rules

Use a shared allocator for new series, available without installing unrelated modules. Store the reference against the stable record ID. Enforce uniqueness in the database by business, series and normalized value. Use the [catalog collision rules](2026-12-26-automatic-item-codes-design.md) across POS and Inventory, including barcode conflicts. Never use a row count to predict the next number.

Recheck business, site, module and action rights. Lock the relevant counter and commit the claim, source record and retry result together. A retry of the same request returns the original result; changed input with that key fails. Opening a form, cancelling, previewing an import or rolling back a failed write consumes nothing. Never recycle issued codes after voiding or archiving. Do not promise gapless numbering. Assigning a number alone must not move stock, post money, authorize a user or trigger a second document.

## Staff workflow

1. **Create:** The clerk sees “Automatic on save” or the existing issue rule, such as “Assigned when sent”. Setup, Quick Create, imports and background creation follow the same rules as the main screen.
2. **Find and hand over:** Show the assigned code beside the name or title. Support copy, exact search, lists, authorized pickers, print and export. In normal workflows show a name or status rather than a raw UUID if there is no code yet.
3. **Follow the work:** A salesperson opens an order. If the workshop creates a work order for it, that document has its own `WO-` and links back to the `SO-`. The invoice gets its own `INV-` only when sent. The same item SKU appears throughout; three documents do not mean three items.

## Rollout and verification

| Stage                               | Done when                                                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Foundation and items             | [Inventory and POS](2026-12-26-automatic-item-codes-design.md) pass standalone and combined creation, import, scan and tracking tests. Direct SQL and concurrent tests prove uniqueness, isolation, rollback and safe retries. |
| 2. People and places                | CRM, Staff, Memberships, locations and machines retain identity across role changes, moves, renewals and edits. Card and login access tests still pass.                                                                        |
| 3. Other new references             | Deals, recipes, shifts, leave, payroll, bookings, expenses, projects, tasks, forms, submissions and files pass create, lookup and lifecycle tests, including restricted roles and disabled modules.                            |
| 4. Existing documents and handovers | Orders, Purchasing, Payables, Production, Jobs, POS and Invoicing retain configured series, issue timing and history. Verify linked references across the full workflow, including cancellations and retries.                  |

For each stage, test the affected modules independently of optional neighbors. Rehearse any migration on disposable data and staging first. Update the [business workflow guides](../../README.md#business-workflow-guides), operator manual, in-app Workflow map and [verification report](../VERIFICATION.md) with the feature, not at the end of the rollout.

**Still needs people:** Review sample mappings and conflicts with the business owner before any historical backfill. No historical backfill was performed. See the [hosted upgrade](../VERIFICATION.md#hosted-database-rollout--0054).
