# CoreDesk · One ERP, usable one module at a time

Agreed direction · design details in draft · 2026-12-23 · Baseline: `0f3230c` · No implementation authorized by this document

**First release test:** A shop owner selects Inventory and Point of Sale (POS), receives ten units, sells three, and returns one to stock. The receipt, drawer and eight remaining units agree. Nobody sets up CRM, HR, Tasks, Invoicing or Accounting. The same release also works for a stockroom with no till and a cashier with no warehouse.

**Production expansion · 26 December 2026 · P1–P7 verified locally:** [Business workflows and worked examples](2026-12-25-production-workflows.md) · [Architecture, decisions and acceptance stages](specs/2026-12-25-production-expansion-design.md). The [operator manual](../manual/index.html#production) covers setup, independent release review, job cards, dated planning, reservations, unused returns, inspection, rework, accepted receipts, machine bookings, downtime, card time review, cost reconciliation and attendance comparison. The [synthetic pilot and recovery rehearsal](VERIFICATION.md#production-pilot-and-recovery) did not enroll a live business.

**Automatic references · 26 December 2026:** [Workflow and examples](2026-12-26-automatic-references.md) · [All 17 modules](specs/2026-12-26-automatic-numbering-design.md). New records get readable codes without changing existing document numbers.

**Optional integrations · 26 December 2026:** [Connected apps](specs/2026-12-26-integrations-design.md) · [CoreDesk AI](specs/2026-12-26-coredesk-ai-design.md) · [Business workflow](../manual/index.html#coredesk-ai)

**Shared Contacts · 26 December 2026:** [Directory and duplicate review](../manual/index.html#contacts) · [Design](specs/2026-12-26-contacts-design.md) · [Verification](VERIFICATION.md#shared-contacts). Contacts uses the existing customer and supplier permissions, not a new module or another set of business records.

**Workspace navigation · 26 December 2026:** [Using the two sidebars](../manual/index.html#desk) · [Verification](VERIFICATION.md#workspace-navigation). Desktop and mobile share the same permitted page groups. Favorites reorder workspaces in the current browser, independently of saved overview layouts.

**System & maintenance · 26 December 2026:** [Owner workflow](../manual/index.html#maintenance) · [Design](specs/2026-12-26-maintenance-design.md) · [Verification](VERIFICATION.md#system--maintenance). Shared scheduler timestamps are separate from business-specific delivery and integrity checks. Owners can pause one business temporarily without disabling recovery settings.

**In-app manual · 26 December 2026:** [Help beside the notification bell](../manual/index.html#desk--get-help-without-leaving-your-work) opens the current guide, chapter list or troubleshooting in a separate tab. The signed-in reader and offline manual use the same source. [Verification](VERIFICATION.md#in-app-manual).

**Camera scanning · 26 December 2026:** [Operator guide](../manual/index.html#scanning) · [Verification](VERIFICATION.md#camera-scanning). One on-demand browser scanner feeds existing membership, checkout, product and production workflows. No new access rights, credentials or database migration.

## 1. Product goal

The product brief asks for one reusable system, available hosted or dedicated, with only the business functions each organization chooses. An industry is a useful starting configuration, not a permanent choice or a separate codebase.

Success means:

1. The three small configurations above can each start from an empty organization. An existing full-suite organization keeps working alongside them.
2. An owner can add a capability without duplicating items, re-entering sales, rewriting history or forking the application.
3. A disabled module requires no setup, exposes no operational screens or commands and cannot create new business records through background work.
4. A business can combine counter sales and warehouse dispatch without deducting one sale twice.
5. A second, service-oriented workflow uses the same access and activation rules without installing a retail workflow.
6. A cashier can request a refund and a stock clerk can submit a discrepancy without gaining authority to approve their own work. Neither workflow requires HR.
7. A developer can install Inventory, POS or both into a second compatible application with their required shared services, without building the complete starter or creating unrelated business tables.

## 2. Decisions

The 2026-12-23 planning discussion settled **1C, 2A, 3C and 4B**. The IDs below follow the 22-item decision list from that discussion and replace the earlier draft numbering. **Decided** is product direction, not authorization to implement. **Default** is the working recommendation; details can change as we test the pilot. **Open** does not block technical planning.

| ID      | Direction                                                                                                                                                               | Why                                                                                                       | Status                                            |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| D1      | One ERP with selectable modules.                                                                                                                                        | A shop can use just Inventory and POS.                                                                    | Decided                                           |
| D2      | Modular monolith: Next.js, TypeScript, PostgreSQL, Drizzle and Better Auth.                                                                                             | Keep a single transactional application per deployment and reuse the current stack (2A).                  | Decided                                           |
| D3      | Both per-organization activation and independently installable modules for another compatible project.                                                                  | Owners choose what to use; developers choose what to ship (1C).                                           | Decided                                           |
| D4      | Hosted and dedicated deployments from the same product.                                                                                                                 | Support shared hosting and client-controlled installations without maintaining forks.                     | Decided                                           |
| D5      | Audit and refactor incrementally rather than rewrite.                                                                                                                   | Retain working workflows, data and tests (4B).                                                            | Decided                                           |
| D6      | PostgreSQL with organization isolation.                                                                                                                                 | Tenant identity must follow records, transactions and background work.                                    | Decided                                           |
| D7      | Organization → legal companies → branches → operating locations.                                                                                                        | Start with one company for the pilot; distinguish legal ownership from physical stock.                    | Default                                           |
| D8–D10  | [Built-in and custom roles, scoped permissions and configurable approval steps](./specs/2026-12-23-roles-and-approvals-design.md).                                      | A request is not approval, and neither should require HR.                                                 | Default                                           |
| D11–D12 | Support administrator configuration **and** developer extensions (3C). Start with editable fields, policies and transitions; use versioned interfaces for new behavior. | Avoid client forks without giving users arbitrary code execution. Neither path bypasses integrity checks. | Decided direction; detailed editor scope proposed |
| D13     | Optional full double-entry accounting.                                                                                                                                  | A till needs payment history, not a chart of accounts.                                                    | Default                                           |
| D14     | Editable, combinable industry presets.                                                                                                                                  | A single organization can run a counter, workshop and wholesale operation together.                       | Default                                           |
| D15     | Immutable history for critical transactions.                                                                                                                            | Use linked corrections rather than rewriting posted facts.                                                | Default                                           |
| D16–D18 | Per-business branding, Philippine-first configurable localization, responsive web and installable PWA.                                                                  | Reuse one release across clients. These are not prerequisites for the first inventory test.               | Default                                           |
| D19–D21 | Selective offline workflows, provider interfaces and webhooks, optional AI under the same permissions and approvals.                                                    | Later features; define reconciliation, failure handling and access before enabling them.                  | Default                                           |
| D22     | Future licensing and business model. Existing [MIT license](../../LICENSE) unchanged.                                                                                   | Open core with paid extensions or hosting was an option, not a firm selection.                            | Open                                              |

**Desk layout — decided 2026-12-23:** Use [Design D · Dual sidebar](./desk/index.html) as the shared navigation for standalone modules and the full suite. The A–C alternatives remain in [comparison mode](./desk/index.html#view=D&compare=1) for reference, not as user settings.

**Build approach:** keep the current full starter working alongside the pilot. Use disposable data, additive migrations, an explicit upgrade path and staged rollout. Do not rewrite deployed migrations. Test Inventory, POS, the pair and the complete suite. See the [dependency map and activation specification](./specs/2026-12-23-module-independence-design.md) for the distinction between installed, enabled and authorized.

## 3. What we can keep and what must change

See the [foundation audit and implementation order](./specs/2026-12-23-foundation-design.md) for the shared services, pilot entry points, proposed database rules and acceptance checks. The audit distinguishes existing code from proposed controls.

The repository has 28 packages, not 28 independent products. Keep the [organization and role model](../../packages/auth/README.md), [feature settings](../../packages/features/README.md), [audit trail](../../packages/audit/README.md), [transactional outbox](../../packages/events/README.md), [money movement history](../../packages/ledger/README.md) and [integration tests](../../tests/integration/). The money history tracks receipts and payments, not double-entry accounts or profit.

| Gap                                                                                | Evidence in this revision                                                                                                                                                                                                                                                                                                                   | Resolution                                                                                                  |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| G1. An off switch is not yet a complete access boundary.                           | [Feature defaults](../../packages/features/src/definitions.ts) start every module on. The [page guard](../../apps/starter/src/lib/features.ts) checks activation; [POS actions](../../apps/starter/src/app/actions/pos.ts) and [Inventory actions](../../apps/starter/src/app/actions/inventory.ts) check permissions, not that page guard. | Stages 0–1: inventory all entry points; enforce both checks.                                                |
| G2. Even an untracked till needs a warehouse today.                                | The [register schema](../../packages/db/src/schema/pos.ts) requires an Inventory location. [POS service](../../packages/pos/src/service.ts) joins locations and also consults customer, membership and employee records.                                                                                                                    | Stages 2–3: separate a register from its optional stock source and isolate integrations.                    |
| G3. Shared calculations and follow-ups pull in unrelated modules.                  | [Inventory definitions](../../packages/inventory/src/definitions.ts) import CRM money utilities; [POS definitions](../../packages/pos/src/definitions.ts) import Invoicing math. [Inventory service](../../packages/inventory/src/service.ts) calls Tasks directly.                                                                         | Stages 2–3: move common calculations to small libraries; optional work runs through explicit integrations.  |
| G4. Connected behavior has tests, but it is not the same as independent operation. | [Connection tests](../../tests/integration/connections.test.ts) exercise discounts, clock-in and reorder tasks. [POS tests](../../tests/integration/pos.test.ts) cover races, refunds and tenancy.                                                                                                                                          | Stages 0–4: keep these and add configuration, transition and disabled-path tests.                           |
| G5. A job title is not approval authority.                                         | [Job presets](../../packages/auth/src/catalog.ts) are editable, but [approval role routing](../../packages/approvals/src/index.ts) currently targets built-in roles.                                                                                                                                                                        | Stages 1–3: allow scoped job reviewers, distinguish request from execution, and prove both work without HR. |

### What the existing business workflows teach us

Generalized planning examples only. Use synthetic records, not client data or implementation code.

| Scenario                          | Reuse                                                 | Keep optional                                                               |
| --------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------- |
| Counter retail vs. distribution   | Items, quantities, location balances, stock movements | Immediate issue at checkout vs. reservation and partial release at dispatch |
| Club outlet vs. walk-in shop      | Till, shifts, receipts, refunds                       | Membership validation, member charge account, outlet restrictions           |
| Corporate sales vs. public store  | Catalog, orders, payments                             | Account-specific prices, credit approval, customer portal                   |
| Workshop vs. materials processing | Stock issues, receipts, cost attribution              | Job sign-off, bills of materials, lot ancestry, yield and waste             |
| Appointment vs. project services  | People, permissions, schedules, documents             | Specialist records, milestones, completion evidence and billing gates       |

## 4. Proposed foundation

### Installation and activation

The developer installs a set of modules in a compatible host application. The owner enables a subset for each organization. Staff receive specific actions within that subset; a transaction may still need review. A disabled module keeps its records. A never-installed module must not be imported, queried or migrated. Adding a module to the deployment never switches it on for every organization.

### Boundaries and records

- **Platform:** organization, membership, scoped roles, permissions, shared approval rules and inbox, module settings and change history, audit and events. Keep money/quantity math shared without making users configure finance. Do not put every business table in the core.
- **Shared catalog capability:** one stable item identity, SKU, name, unit and base price. Used by either module without a separate app to configure. Preserve existing product IDs. Inventory owns tracking policy, locations, costs, movements and balances; POS owns registers, shifts, sales, tender records, receipt snapshots and refunds.
- **Integration:** the application connects enabled capabilities. A register may have a stock source; a tracked sale line links to its actual movement. Optional customer lookup, member discount, staff clock-in and reorder tasks only participate when configured. No business module needs another module's UI.
- **Scope:** organization is the isolation boundary. A register is not a warehouse; a warehouse is not a legal company. Start the pilot with one operating company per organization. Resolve legal entity, branch permissions and fiscal boundaries before multi-company postings.

Each module declares its identifier, provided capabilities, true prerequisites, optional integrations, permissions, entry points, setup checks, background work and safe shutdown conditions. Model requirements by **action**: a tracked sale needs a stock source; a walk-in service sale does not.

### Rules that must survive every configuration

1. Resolve the organization from the session or trusted job context. Require both enabled capability and action permission. Apply this to direct requests, search, exports, dashboards and jobs, not only navigation. Use organization-scoped database keys for relationships.
2. A sale, tender record, money movement, applicable stock issue and outbox event commit in one database transaction. Preserve row locks, retry keys and refund limits. An external payment provider is not part of that transaction; reconcile provider retries separately if introduced.
3. Inventory is the only writer of stock movements. A tracked line cannot silently become untracked when setup is incomplete. For one fulfillment, issue once at checkout **or** dispatch, never both. A reservation changes availability, not physical on-hand.
4. Optional follow-ups may run later. Check eligibility at event time and execution time; deduplicate retries. Enabling Tasks tomorrow must not create tasks for yesterday's sales by surprise.
5. Preserve posted history. Refunds reference the original line; a return to stock requires a corresponding tracked issue and a valid destination. Corrections are new entries, not edits to past receipts.
6. Preview configuration changes and block unresolved dependencies. Close affected shifts and resolve active stock commitments before switching modes. Keep historical links and balances. Re-enabling must not replay old sales or reset stock; require a count where stock drift is possible.

### Roles and approvals

An enabled module determines what the business uses. A role determines what a person can do and where. An approval rule determines which specific transactions need another person's decision. Use the [starter role matrix and approval scenarios](./specs/2026-12-23-roles-and-approvals-design.md) for the pilot. Require no HR setup for role-based review. Keep approval policy editing separate from reviewing requests.

### Desk navigation · Design D

- The narrow left rail switches between Desk, Approvals and the person's available workspaces. The collapsible sidebar beside it shows pages for the active workspace. On phones, one drawer contains both levels.
- Switching workspaces restores the last accessible page in each. A saved link or remembered page must never restore access after a role, branch or module change. Recheck access before loading records; fall back to an authorized overview or Desk.
- Build both levels, search, shortcuts and badges from the same installed, enabled and permitted entries. Omit empty groups. A cashier in an Inventory + POS shop can use POS and follow their refund requests without seeing stock reports or review actions. A stock clerk can use Inventory without seeing register totals.
- Keep setup and role switching in the HTML simulator only. Production uses the signed-in person's scoped grants and server-side checks. The preview demonstrates navigation, not enforcement.

### First walkthrough

Assume an empty shop, zero opening cash, no tax or discount, and one item at ₱100. This shop requires a supervisor to approve refunds.

| Step | Actor            | Operation                                                         | Observable result                                                             |
| ---- | ---------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1    | Owner            | Choose Inventory + POS, create one location and link a register.  | Only relevant setup, navigation and reports appear.                           |
| 2    | Stock clerk      | Receive 10 units.                                                 | On-hand 10; one receipt movement.                                             |
| 3    | Cashier          | Open shift and sell 3 for ₱300 cash. Retry the same request.      | One sale, one receipt, one stock issue; 7 on hand, ₱300 expected.             |
| 4    | Cashier          | Request a ₱100 refund and restock of 1 unit.                      | Pending review; still 7 on hand and ₱300 expected.                            |
| 5    | Shift Supervisor | Review the receipt and approve the exact request for this outlet. | Authorized, not yet paid out. Rejection would leave cash and stock unchanged. |
| 6    | Cashier          | Complete the approved return once at the till.                    | One linked return; 8 on hand, ₱200 expected.                                  |
| 7    | Cashier          | Count ₱200 and close.                                             | Zero variance. No CRM, task, invoice, HR or purchasing records created.       |

## 5. Delivery sequence

### Stage 0 — Map dependencies and capture existing behavior

The [dependency audit](./specs/2026-12-23-module-independence-design.md) and [foundation review](./specs/2026-12-23-foundation-design.md) identify the first blockers. The [first critical refactor](./VERIFICATION.md) records the original baseline and the remaining installation blockers.

- [x] Review the common foundation and trace the two pilot modules’ page, action and export boundaries at revision `0f3230c`.

- [ ] Classify imports, foreign keys, queries, settings, menus, dashboards, actions, scheduled jobs and event handlers as shared, required, optional or accidental. Start with Inventory and POS.
- [ ] Define synthetic fixtures for the four configurations. Record current failing scenarios separately from existing regression tests.

**Done when:** every dependency in the pilot has an owner and a disposition, and the first failing step for each unsupported setup is reproducible on a disposable database.

### Stage 1 — Make activation enforceable before adding screens

- [x] Centralize module keys, titles, package prerequisites, navigation permissions and the first optional workflow checks in the [registry](../../packages/core/src/modules.ts).
- [ ] Complete the module contract and per-organization configuration. Preserve existing effective selections, including old defaults. New organizations explicitly choose modules; newly introduced optional modules default off.
- [ ] Check access at server boundaries and validate transitions inside the write transaction. Test tenant keys, concurrent settings changes, direct calls and workers.
- [ ] Verify the Design D navigation against each pilot configuration and role. Test switching workspaces, mobile navigation, scoped counts and search, and a deep link after revoking access.
- [ ] Separate request, review, completion and policy administration. Test multiple roles, wrong-outlet access, self-review, revoked permissions and duplicate decisions.

**Done when:** a user with POS permission in two organizations can sell only in the one with POS active. A stale tab or queued job cannot bypass a switch-off.

### Stage 2 — Prove both standalone modes

- [x] Install, type-check and run each pilot service against a separate minimal database in a clean consumer fixture.
- [ ] Compose each pilot’s web routes and jobs without the full starter and provide a production upgrade path.
- [x] Extract shared calculations from CRM, Inventory and Invoicing and check reduced package installs for both pilots.
- [x] Share catalog validation and pricing. Store non-stock goods and services independently of the stock ledger.
- [ ] Connect an existing untracked item to stock tracking without replacing its identity. Preserve historical IDs, prices and links.
- [x] Inventory only: receive, transfer, count and display low stock without Tasks or Purchasing. POS only: create a register without a warehouse, sell untracked items, issue receipts, refund and close.
- [ ] Offer scoped job presets and custom roles during setup. Demonstrate both a reviewed count variance and a reviewed refund with HR off in their respective standalone setups.

**Done when:** Inventory and POS each pass in two contexts: enabled alone in the suite and installed alone in a separate host. Each clean host builds and migrates without absent business packages or tables, then completes the corresponding workflow.

### Stage 3 — Connect the two modules and make switching safe

- [ ] Install both modules in a clean host and upgrade a POS-only host to the pair. Verify that administrator configuration and an optional developer extension survive upgrades without editing module source.
- [ ] Add tracked checkout and returns through the stock writer. Gate optional integrations and supply only the relevant setup, search, navigation and reports.
- [ ] Add Inventory to a running POS shop: map existing items, count opening stock and set a tracking start point. Do not deduct historical sales. Preview blockers before disabling.

**Done when:** the walkthrough reconciles; two tills racing for the final unit yield one success; a failed checkout leaves no partial records; turning a module off and back on preserves history.

### Stage 4 — Prove reuse beyond retail, then expand

- [x] Distribution readiness (local): [compare free stock across authorized shipping locations](2026-12-26-sales-dispatch.md). Confirmation is not a hold. Dispatch still ships a whole order from one site. [Verification](VERIFICATION.md#sales-dispatch-and-migration-checks).
- [ ] Distribution: reserve 10, dispatch 6, leave 4 reserved; payment must not issue stock again. Services: book and complete an appointment without stock, then enable billing without recreating the booking.
- [ ] Run the existing full-suite regression tests and test migration and rollback with synthetic historical records. Verify a shared deployment and an isolated installation using the same release.

**Done when:** retail, distribution and services use the same activation rules without a client-specific fork. Existing totals and document links reconcile before and after migration.

**Later, not prerequisites for the pilot:** double-entry accounting and valuation, multi-company consolidation, payroll localization, advanced manufacturing, arbitrary custom document builders, subscription billing and a public package marketplace. Independent installs are in scope; public registry publication is not required to prove them. Scope these independently rather than hiding them inside the platform core.

## 6. Decisions to revisit

| Question                                                   | Recommended starting point                                                                                                | Owner / deadline                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Which business model and licensing apply to new offerings? | Leave the current license intact while evaluating hosting, internal use and separately licensed extensions.               | Product owner · before commercial packaging |
| How should a stock-tracked shop stop tracking?             | No silent fallback. Close shifts, resolve commitments, preserve history and require an explicit cutover.                  | Operations lead · before stage 3            |
| Which variation should follow the shop pilot?              | Distribution first to test stock timing, then appointments to test a non-stock workflow.                                  | Product owner · before stage 4              |
| When should bookkeeping become authoritative?              | Keep cash movement reporting distinct from accounting until opening balances, postings, reversals and close are reviewed. | Finance lead · before accounting rollout    |

**Phase 2C:** the starter now has Desk D navigation, selectable business presets, a one-way stock cutover and optional reviews of refunds and count differences. See [verification and limits](./VERIFICATION.md#phase-2c--retail-workflows-and-desk-d).

**Phase 2D:** owners can assign POS and Inventory access by branch, register or stock location. Refunds and stock corrections have separate request, review and completion rights. See [site access, test evidence and rollout](./VERIFICATION.md#phase-2d--scoped-retail-access).

**Phase 2E:** [module installer](./specs/2026-12-24-module-installer-design.md) adds reviewed per-business activation and a [source generator](../../scripts/create-modules.mjs) for fresh Inventory, POS and shop services.

**Phase 2F:** the [guided setup](./specs/2026-12-24-business-setup-design.md) follows the effective selection, checks live retail records and saves owner reviews. See [verification](./VERIFICATION.md#phase-2f--guided-business-setup).

**Phase 2G:** the [role-aware Desk](./specs/2026-12-24-role-dashboard-design.md) shares navigation permissions, scopes current work and uses the same metrics for charts and CSV. [Verification and previews](./VERIFICATION.md#phase-2g--role-aware-desk).

**Phase 2H:** [Inventory and POS overviews](./specs/2026-12-24-workspace-overviews-design.md) add personal layouts per membership and workspace without changing permission grants. [Previews and rollout](./VERIFICATION.md#phase-2h--personal-workspace-overviews).

**Phase 2I:** [HR, Sales, Purchasing and Finance](./specs/2026-12-24-business-overviews-design.md) reuse the personal dashboard. Sales and Finance adapt to individual modules; HR separates personal records, attendance and leave decisions. [Previews and verification](./VERIFICATION.md#phase-2i--business-workspace-overviews).

**Phase 2J:** [Workflow map](./specs/2026-12-24-workflow-map-design.md) explains responsibilities, handoffs and exceptions for the six workspaces. The map is read-only; the destination pages still enforce permissions. [Examples and checks](./VERIFICATION.md#phase-2j--workflow-map).

**Phase 2K:** [My Work](./specs/2026-12-24-my-work-design.md) brings personal tasks, current decisions and ready transactions together in Desk. Each item opens in its original screen. [Examples and checks](./VERIFICATION.md#phase-2k--my-work).

**Phase 2L:** The [Notification Center](./specs/2026-12-24-notification-center-design.md) separates current reminders from searchable event history. Snooze controls follow each membership and the business calendar. [Examples and checks](./VERIFICATION.md#phase-2l--notification-center).

**Phase 2M:** [Global Search](./specs/2026-12-24-global-search-design.md) adds live record search to the Desk palette. The host supplies an optional provider; the shared shell does not depend on any business module. [Examples and checks](./VERIFICATION.md#phase-2m--global-search).

**Phase 2N:** [Quick Create](./specs/2026-12-24-quick-create-design.md) offers the existing customer, product, draft invoice, expense and personal task forms from the Desk header. Access depends on enabled modules and the member’s permissions. [Checks and previews](./VERIFICATION.md#phase-2n--quick-create).

**Still separate:** site permissions for other business modules and independently packaged web installers. Standalone service checks do not prove a standalone web installation.
