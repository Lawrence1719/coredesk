# Foundation verification

23 December 2026 · [Roadmap](./OVERVIEW.md) · [Audit at revision 0f3230c](./specs/2026-12-23-foundation-design.md)

**Initial scope:** the existing full starter. For isolated deployments see [Phase 2B](#phase-2b--independent-inventory-and-pos-services). No deployment. Tests ran on a disposable loopback-only PostgreSQL 17 instance with synthetic organizations. No migration ran against a project or customer database.

## Evidence

- Before changes: 398 tests passed in 25 files. Five new cases then reproduced the disabled receipt, disabled shift, unguarded stock write, sole-owner review and missing-step problems against the original implementation.
- After changes: `pnpm --filter @coredesk/tests test` passed 409 tests in 26 files. `pnpm typecheck` passed all 29 tasks. `pnpm lint` and `pnpm --filter @coredesk/starter build` passed.
- [Test bootstrap](../../tests/setup/global.ts) recreates its target database. Run only with a dedicated disposable test database. The [module action tests](../../tests/integration/module-access.test.ts) use real auth and PostgreSQL; the Next.js post-response scheduler is stubbed. These are not browser or production-permission tests.

| Boundary               | Evidence and result                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Access                 | [Module tests](../../tests/integration/module-access.test.ts): authorized receipt and CSV succeed; disabling Inventory blocks a stale receipt, export and direct stock write. Changing organization changes access. A Viewer cannot open a shift. The POS switch cannot leave an open shift stranded, including during a race.                                                 |
| Approvals              | [Foundation tests](../../tests/integration/foundations.test.ts): disabled source module, missing steps, self-review including direct decision insertion, explicit opt-in, conflicting decisions and invalid settlement events. [Purchasing](../../tests/integration/purchasing.test.ts) and [Payables](../../tests/integration/payables.test.ts) retain successful settlement. |
| Trading                | [Connection tests](../../tests/integration/connections.test.ts): disabled inventory and customer lookups are absent from the till; stale IDs cannot charge. Disabling optional discounts and tasks still allows a valid sale. The [ledger assertions](../../tests/integration/foundations.test.ts) verify that restricted totals exclude other sources.                        |
| Public access and jobs | Disabled links are covered for [forms](../../tests/integration/forms.test.ts), [bookings](../../tests/integration/bookings.test.ts), [invoices](../../tests/integration/invoicing.test.ts) and [membership cards](../../tests/integration/memberships.test.ts). Membership work and collection tasks were tested with their switches off.                                      |

A separate synthetic upgrade check applied migrations 0000–0036, created a warehouse and disabled Inventory, then applied 0037. The existing warehouse remained readable in SQL, a new write failed with SQLSTATE 23514, and re-enabling Inventory allowed a second warehouse without losing the first.

## Initial limitations before the core extraction

- **Independent installation:** in two fresh, manifest-only pnpm workspaces, each included one pilot module plus config, DB, events, audit, notifications, features and money history. Both offline installs stopped at the first missing workspace dependency, CRM. No build or migration was possible in those workspaces. Do not interpret the full starter's green tests as standalone support.
- **Remaining platform work:** selectively composed schemas, branch-scoped grants, versioned module selection, event-time eligibility across disable/re-enable, and distinct request, review and payout workflows for refunds and stock variances. The existing refund and count permissions are still direct operations. The [Desk preview](./desk/index.html) remains a prototype.
- **Rollout:** review [migration 0037](../../packages/db/drizzle/0037_module_write_guards.sql) against a staging copy and runtime DB role before deployment. Check for pre-existing open shifts in organizations with POS already disabled and resolve them. A sole owner with self-approval off needs another eligible reviewer; review coverage before rollout. Test delayed approvals and inspect failed deliveries after reactivation.

## Phase 2 checkpoint — shared core and registry

The [shared core](../../packages/core/README.md) compiled and ran outside the starter. The registry distinguishes 17 switches from 16 business packages (Projects and Tasks share a package), supplies 19 navigation entries with permissions, and checks 11 optional connections. The existing 17 defaults and stored overrides remain intact. This is not a new onboarding flow or a deployment installer.

The [pilot check](../../tests/scripts/check-pilots.mjs) copies only source and build inputs into fresh offline pnpm workspaces. Neither pilot now needs the CRM or Invoicing **package**. This supersedes the initial missing-CRM result above.

| Pilot     | Selected package + shared infrastructure only | With registry dependencies                         |
| --------- | --------------------------------------------- | -------------------------------------------------- |
| Inventory | Install stops: missing Tasks                  | Tasks + Inventory installed and type-checked       |
| POS       | Install stops: missing Inventory              | Tasks + Inventory + POS installed and type-checked |

The shared DB package still includes all schemas. No independent migration, web host or standalone checkout is claimed. Package requirements never activate the corresponding switches. Run the two commands in the [core README](../../packages/core/README.md) to repeat both checks.

The full starter passed 420 tests in 27 files on disposable PostgreSQL, all 30 type-check tasks, lint and production build. The [11 new cases](../../tests/integration/core.test.ts) cover calculation compatibility, selection and integration behavior, permissions and manifest drift. No new migration or deployment in this checkpoint.

## Phase 2B — independent Inventory and POS services

23 December 2026. This supersedes both missing-package results above. The [isolated runner](../../tests/scripts/check-pilots.mjs) installed each business package in a new offline workspace with shared infrastructure only. Each ran against its own new PostgreSQL 17 database, using [selected migrations](../../packages/db/pilot-schema.mjs), not a full schema with other switches hidden. The [CI job](../../.github/workflows/ci.yml) now repeats this check.

- **Inventory only:** [workflow](../../tests/scripts/verify-inventory.mjs) received 10, transferred 4, counted 6 and 4, rejected a withdrawal of 5 from the second location without changing either balance, and reached the reorder threshold. No POS, Tasks, CRM, HR or Purchasing tables.
- **POS only:** [workflow](../../tests/scripts/verify-pos.mjs) registered a counter without a warehouse. It sold two services at the server price of 15 each despite a submitted 0.01 price, replayed the sale without another charge, retrieved the receipt, refunded 15 without stock and closed at 20 with a float of 5. Ledger entries were +30 and −15. No stock, location, customer, membership, HR or invoice tables.
- **Shared installation:** [POS tests](../../tests/integration/pos.test.ts) cover mixed baskets, tenant isolation, conflicting IDs, disabled integrations and a service refund after activating Inventory. [Action tests](../../tests/integration/module-access.test.ts) verify a Viewer and a disabled business cannot create an item. The full suite passed 425 tests in 27 files, 31 type-check tasks, lint and the starter production build. The frozen offline lockfile install passed.
- **Browser:** in the locally built full starter with only POS enabled, a new synthetic owner registered a stockless counter, added a service, opened a shift, charged $15 and viewed the paid receipt. Staff and customer controls were absent. No deployment or customer database was used.

**Phase 2B boundaries at that checkpoint:** [migration 0038](../../packages/db/drizzle/0038_standalone_catalog.sql) is the additive full-suite schema change. Apply before the new starter. The [catalog](../../packages/catalog/README.md) keeps stock IDs separate from non-stock references. Checkout and refund routing are enforced in the services; no new raw-SQL stock-issue or refund matching trigger was added. The pilot schemas are for fresh installations, not production upgrades. Separately packaged web frontends, a historical cutover from non-stock to tracked items, approval-based refunds and reviewed count variances are still open.

## Phase 2C — Retail workflows and Desk D

24 December 2026 · Use the normal migration runner through [0039](../../packages/db/drizzle/0039_retail_workflows.sql) before starting the updated full host. The check runs used temporary databases, not an existing installation.

- **Installation:** [six presets](../../packages/core/README.md#business-presets) cap host modules or populate the tenant form before saving. The standalone service pilots use the same preset resolver. Their synthetic owners submit reviews to a different administrator without installing HR.
- **Operations:** [start tracking](../../packages/catalog/README.md#start-tracking-a-good) with a verified opening quantity and cost. Identity and prior receipt prices are preserved. Never resell a tracked good as stockless when Inventory is unavailable.
- **Approvals:** an owner or policy administrator can configure **Settings → Approval rules → POS refunds / Stock count variances**. The threshold compares refund value or absolute variance at unit cost in the specified currency. A blank threshold includes zero-value differences. Exact counts post normally. Reviewers may be named members, owners or administrators. Existing organizations keep direct action when no rule matches.
- **Execution:** an eligible reviewer decides in Inbox. The requester completes an approved transaction under **Your requests** with current execution privileges. The original shift, balance, line quantities, location, cost and movement history are checked as applicable. Changed conditions require cancellation and resubmission. A rejection includes a reason. Approval alone does not move stock or money.
- **Checks:** [retail workflows and direct SQL assertions](../../tests/integration/retail.test.ts), [server action authorization](../../tests/integration/module-access.test.ts), and [UTC dashboard grouping](../../tests/integration/reports.test.ts). Both isolated pilots exercise review and completion. Browser checks used a synthetic shop: selected and saved the retail preset, opened a location, started tracking 8.5 units, confirmed stock, switched workspaces, collapsed and reopened the panel and navigated the mobile drawer.
- **Limits:** grants are organization-wide. A requester still needs adjustment/refund permission. Separate request-only roles, arbitrary job-role reviewers, outlet-specific delegation, reviewed write-offs, reverse cutover and separately packaged web installers are not included. The database guards do not replace authenticated server access or provide a general stock/financial reconciliation engine.

**Result:** 432 tests passed in 28 files, 31 type-check tasks passed, lint and the production starter build passed, and both fresh standalone service workflows passed. The production-build browser run also saved a POS refund policy. See [Desk D with the retail preset](./desk/retail-stock.png) and [mobile movement history](./desk/mobile-movements.png) from that run.

## Phase 2D — Scoped retail access

24 December 2026 · Run the normal migrations through [0040](../../packages/db/drizzle/0040_retail_scope.sql) before updating the starter. Existing registers and locations are registered automatically. Existing members keep their account permissions until an owner saves site assignments for them.

1. In **Settings → Site access**, create a branch and map its registers and stock locations. A branch grant follows changes to that mapping. Use an individual register or location when access should not follow the entire branch.
2. Select a team member and customize a preset. Preview the assignments and save. Site assignments replace that member's POS, Inventory and approval administration rights; they do not limit unrelated modules. Removing every assignment denies scoped access. Only **Restore account roles** switches back to ordinary permissions.
3. For a reviewed workflow, assign a reviewer and someone who can complete the approved transaction. In **Settings → Approval rules**, select **Assigned site reviewer** for POS refunds or stock count variances. An owner without that assignment is not a fallback. Without a matching rule, a request-only worker cannot post a difference or refund directly.
4. Review in Inbox. Approval does not move cash or stock. An eligible operator can complete the approved item in Inbox, or the requester can complete it if they have execution rights. For three distinct people, remove completion rights from the requester and give them to the operator.

[Desktop settings](./desk/site-access.png) · [Mobile settings](./desk/site-access-mobile.png). A production-build browser run with synthetic accounts created a branch, mapped a register, saved and reloaded a cashier assignment, and configured an assigned reviewer. The cashier saw only the assigned register and no Inventory workspace.

| Rule                                                                         | Enforcement                                                                                                                                                                                           | Positive and negative evidence                                                                                                                                                     | Result |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Only valid member, site and permission combinations; empty grants stay empty | [Profile validation](../../packages/db/drizzle/0040_retail_scope.sql#L55) and [site lookup](../../packages/db/drizzle/0040_retail_scope.sql#L92)                                                      | [SQL profile checks](../../tests/sql/retail-scope.sql#L36) and [owner, tenant and stale revision checks](../../tests/integration/retail-scope.test.ts#L83)                         | Pass   |
| Selling on one till cannot use review rights from another                    | [Register operations](../../packages/db/drizzle/0040_retail_scope.sql#L158) and [refund sites](../../packages/db/drizzle/0040_retail_scope.sql#L124)                                                  | [Allowed and denied shifts](../../tests/sql/retail-scope.sql#L45), [two tills and a reviewed return](../../tests/integration/retail-scope.test.ts#L158)                            | Pass   |
| Counts are independent per location; a transfer requires both ends           | [Open reviews](../../packages/db/drizzle/0040_retail_scope.sql#L115) and [movement guard](../../packages/db/drizzle/0040_retail_scope.sql#L309)                                                       | [Two locations, filtered totals, export and transfer](../../tests/integration/retail-scope.test.ts#L109), [denied receipt and variance](../../tests/sql/retail-scope.sql#L47)      | Pass   |
| Request, decision and posting require their own authority                    | [Request](../../packages/db/drizzle/0040_retail_scope.sql#L137), [decision](../../packages/db/drizzle/0040_retail_scope.sql#L187) and [posting](../../packages/db/drizzle/0040_retail_scope.sql#L229) | [Three-person count and replay denial](../../tests/integration/retail-scope.test.ts#L109), [wrong reviewer and revoked cashier](../../tests/integration/retail-scope.test.ts#L158) | Pass   |

The [integration suite](../../tests/integration/retail-scope.test.ts#L217) runs the rollback-only SQL contract as part of the [CI test job](../../.github/workflows/ci.yml). Local verification on disposable PostgreSQL 17: **436 tests in 29 files**, 31 type-check tasks, lint, starter production build and both isolated service workflows passed.

**Boundary:** authenticated server code supplies the actor for interactive reads. The database guards sensitive writes; this is not general row-level security for direct database clients. Do not expose organization-only system aggregates as scoped reports. Other ERP modules and independent web installers were not validated as site-scoped applications. No existing installation was migrated.

## Phase 2E — Module installer

24 December 2026 · [Design](./specs/2026-12-24-module-installer-design.md) · [Test plan](./plans/2026-12-24-module-installer.md)

| Scope                                  | Status   | Evidence                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Change one business, not the host | Verified | [Installer tests](../../tests/integration/installer.test.ts) keep the second business, stock records and a concurrent policy edit intact. Only one of two competing selections commits.                                                                                                                                                         |
| D2 · Review and apply                  | Verified | [Settings actions](../../apps/starter/src/app/actions/features.ts) reject unauthorized users and old-form module patches. Tests check stale host data, duplicate and unknown keys, linked shifts opened after preview, clock-in requirements, pending count approvals and audit writes.                                                         |
| D2 · Desk D                            | Verified | A synthetic owner created an organization, reset a preset, edited a review, applied the shop preset, used search, switched to POS only on mobile and restored Inventory. Sidebar and policy form matched after reload. [Desktop](./desk/modules.png) · [Change review](./desk/modules-review.png) · [Mobile](./desk/modules-mobile-review.png). |
| D3 · Isolated service workspaces       | Verified | [CI runner](../../tests/scripts/check-pilots.mjs) generated all three projects, refused overwrites, installed offline, type-checked, initialized fresh databases and rejected a second initialization. It checked absent packages and tables, rejected CRM activation and turned the installed selection off and back on.                       |
| D3 · Connected checkout                | Verified | The [shop workflow](../../tests/scripts/verify-shop.mjs) received 10, sold 3, retried checkout, approved and restocked 1. Stock ended at 8 and the ₱200 cash close had zero variance. [Inventory](../../tests/scripts/verify-inventory.mjs) and [POS](../../tests/scripts/verify-pos.mjs) also passed without one another.                      |

**Local result:** 442 tests across 30 files, 31 type-check tasks, lint, starter production build and the three generated workflows passed. Disposable PostgreSQL 17 databases only. No new starter migration beyond 0040. The installer changes availability, not user permissions or historical tracking. Preflight checks cover retail, not every open business process in every module.

**Still needs people:** a deployment owner chooses the host capabilities and validates the business selection before rollout. A developer embedding a generated service must supply the authenticated application and permission checks. No deployment, isolated web frontend or upgrade of an extracted database was performed.

## Phase 2F — Guided business setup

24 December 2026 · [Design](./specs/2026-12-24-business-setup-design.md) · [Test plan](./plans/2026-12-24-business-setup.md)

| Scope                             | Status   | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1 · Owner-only, selected modules | Verified | [Setup tests](../../tests/integration/business-setup.test.ts) cover all 17 module keys, empty selection, disabled steps, a non-owner admin, two businesses and stale submissions. Desktop onboarding reached the guide from Modules.                                                                                                                                                                                                                   |
| D2 · Saved reviews                | Verified | [Settings service](../../packages/features/src/index.ts) uses the locked settings row and audits confirmations. Concurrent edits based on the same state yielded one save. A generic patch cannot issue a confirmation. Browser checks covered reloading, deferring, reopening and reviewing again. The team review follows the module selection.                                                                                                      |
| D3 · Retail                       | Verified | A synthetic shop selected PHP and Asia/Manila, added a stock location, reloaded at the product form and linked a register on mobile. Tests verified zero initial stock, reopening an archived location, preservation of existing till settings and rejection of a stale item currency. A POS-only business added an untracked service without creating a warehouse. [Desktop](./desk/business-setup.png) · [Mobile](./desk/business-setup-mobile.png). |
| D4 · Module-specific guidance     | Verified | Changing to the [Services preset](./desk/business-setup-services.png) replaced retail steps with Customers, Invoices, Bookings and Tasks. Non-retail steps link to their existing screens and save an owner review, not a claim of operational readiness.                                                                                                                                                                                              |

**Result:** 448 tests in 31 files passed on disposable PostgreSQL 17. All 31 type-check tasks, lint, production starter build, desktop and mobile walkthroughs, and the isolated Inventory, POS and combined shop workflows passed. No new migration beyond 0040 or deployment.

**Still needs people:** owners enter actual business details, confirm policies and grant staff access. Inventory operators receive or count real quantities separately. The guide does not certify a live sale, financial posting or compliance.

## Phase 2G · Role-aware Desk

24 December 2026 · [Design](./specs/2026-12-24-role-dashboard-design.md) · [Plan](./plans/2026-12-24-role-dashboard.md) · [Integration tests](../../tests/integration/dashboard.test.ts)

| Decision            | Evidence                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Shared access  | The layout and dashboard use the same request-scoped list of destinations. A cashier can open the authorized till, not team setup or stock. Removing that cashier's only grant removes both metrics and CSV access.                                                                                                                                                               |
| D2 · Period reports | The original CSV exposed two members and one invitation to ordinary staff. The regression now passes. Two registers recorded one receipt each; the cashier saw one and the owner two. The cashier's previous period, daily series and export stayed scoped. HR self-service counts exclude other employees.                                                                       |
| D3 · Current work   | A stock clerk saw the low balance at one location while the other location had no alert. A reviewer saw the decision; only after approval did the operator see completion. Completion cleared it and disabling Inventory removed the workspace data. The HR approver saw another employee's request, not their own. Overdue tasks followed the assignee.                          |
| D4 · Desk D         | Chromium, production build: [owner desktop](./desk/dashboard-owner.png) and [cashier mobile](./desk/dashboard-cashier-mobile.png), same synthetic shop. Expanded the metrics, selected stock movements, followed the review and till links, switched to seven days and downloaded a CSV with only 12 receipts and one shift. Checked widths 320, 375, 390, 768, 1024 and 1360 px. |

**Result:** 452 tests in 32 files passed on disposable PostgreSQL 17. All 31 type-check tasks, lint, production build and isolated Inventory, POS and shop workflows passed. No schema change or deployment.

**Limits:** live alerts reflect the existing workflow lists, not an unlimited backlog report. The approval inbox examines up to 200 pending candidates and Your requests shows 20. Chart days use UTC; cash flow and task deadlines use the business time zone. Site restrictions apply to retail; other modules retain their existing organization or self-service permissions.

**Still needs people:** business owners should confirm their real module choices, approval rules, roles and site assignments before onboarding staff. Preview data is synthetic.

## Phase 2H · Personal workspace overviews

24 December 2026 · [Design](./specs/2026-12-24-workspace-overviews-design.md) · [Plan](./plans/2026-12-24-workspace-overviews.md) · [Integration tests](../../tests/integration/dashboard.test.ts)

| Decision                | Evidence                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Workspaces         | Desk D opened the [Inventory overview](./desk/workspace-inventory.png) and [POS overview](./desk/workspace-pos.png) in a synthetic shop. Followed the low-stock filter, a receipt and an authorized till. Inventory-only and POS-only businesses passed empty-state and disabled-route checks in the starter.                             |
| D2 · Membership storage | Two memberships for the same person had separate layouts. Stale membership IDs, duplicate section keys, empty selections, unknown fields, invalid ranges and revoked access failed. Bad stored data fell back to defaults. Removing a membership deleted its preferences.                                                                 |
| D3 · Scoped work        | A [cashier](./desk/workspace-cashier.png) saw one of two counters and could not load Inventory. A read-only supervisor had no till action. Verified site-specific movement and sale counts, separate count review and completion, and no till settings created by an empty overview.                                                      |
| D4 · Customization      | Chromium production build: reordered using a keyboard, hid a section, saved, reloaded, changed the temporary period, restored defaults and verified Cancel. Checked [desktop](./desk/workspace-editor.png) and [mobile](./desk/workspace-mobile-editor.png) at widths from 320 to 1360 px. Cashier edits did not change the owner's view. |

**Result:** 455 tests in 32 files passed on disposable PostgreSQL 17, as did all 31 type-check tasks, lint, production build, and the three isolated service workflows. The generated services include the preference table, not the web UI. The live lists preview up to five rows; trends count records over UTC days, and POS daily totals use the till time zone. Approvals use the existing Desk queues and limits.

**Rollout / still needs people:** apply [0041](../../packages/db/drizzle/0041_workspace_preferences.sql) through the usual database migration process before serving the new starter routes. No existing business database was migrated or deployed. Owners still assign actual sites and roles; hiding a panel is a personal display choice, not an access rule.

## Phase 2I · Business workspace overviews

24 December 2026 · [Design](./specs/2026-12-24-business-overviews-design.md) · [Plan](./plans/2026-12-24-business-overviews.md) · [Integration tests](../../tests/integration/dashboard.test.ts)

| Decision              | Evidence                                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Personal layouts | In Chromium, opened all four workspaces from Desk D on the production build. At 390 px a member hid a section, saved a seven-day default, reloaded and restored the layout in each workspace. The owner's 30-day default stayed unchanged at 1360 px. Checked page links for both roles and found no horizontal page overflow.                                       |
| D2 · Optional modules | [Sales](./desk/workspace-sales.png) switched from CRM to orders without leaking customer or deal records. Disabling both blocked reads and saves. [Finance](./desk/workspace-finance.png) worked with just expenses, just bills or just invoicing. The [member view](./desk/workspace-finance-mobile.png) excluded supplier bills.                                   |
| D3 · Record scope     | Compared [HR team access](./desk/workspace-hr.png) with [personal time and leave](./desk/workspace-hr-mobile.png). Staff did not see colleagues' requests or clock-ins. Submitters without expense read saw only their own expenses. A partially paid invoice and bill showed the remaining USD and PHP balances separately, with original totals in recent records. |
| D4 · Decisions        | [Purchasing](./desk/workspace-purchasing.png) showed assigned reviews separately from orders awaiting approval. A requester saw no review for a request assigned to the owner. Finance excluded that purchase review, HR excluded the approver's own leave from decisions, and Sales had no approval panel.                                                          |

**Result:** 459 tests in 32 files passed on disposable PostgreSQL 17, plus 31 type-check tasks, lint, the starter production build and isolated Inventory, POS and shop service workflows. Sales and Finance preview up to five oldest open items and five newest records by creation time. Trends use the selected period; operational lists are not limited to it.

**Rollout / still needs people:** no new migration after [0041](../../packages/db/drizzle/0041_workspace_preferences.sql). No deployment or live database changes. Owners still choose modules, assign roles, link employees and configure actual approval rules. These dashboards use existing module permissions; they do not add site grants outside retail.

## Phase 2J · Workflow map

24 December 2026 · [Design and source trace](./specs/2026-12-24-workflow-map-design.md) · [Test plan](./plans/2026-12-24-workflow-map.md) · [Integration tests](../../tests/integration/workflow-map.test.ts)

| Decision         | Evidence                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Coverage    | Checked every guide with approval routing on and off. Verified unique IDs, step order, branch targets, related guides and navigation paths against existing pages. Disabled sources do not expose guides; unsupported setups get an empty state.                                                                                                                      |
| D2 · Permissions | Scoped cashiers, reviewers and combined jobs had different request and execution links. Turning reviews off did not give a cashier direct refund permission. A [member highlighting a leave approver](./desk/workflow-mobile.png) still could not use that step.                                                                                                      |
| D3 · Handoffs    | [Refunds](./desk/workflow-refund.png) and [stock differences](./desk/workflow-stock-dark.png) separate decisions from completion. [Purchase orders](./desk/workflow-purchasing.png) hand work back to the buyer after approval. Leave uses HR instead. Checked the configured deal → order → invoice links and absence of links when the target or automation is off. |
| D4 · Browser     | Chromium production build, synthetic owner and member. Walked 11 guides at 320, 390, 1180 and 1360 px, checked keyboard selection and visible focus, light and dark displays, and 18 destinations including related guides. No page overflow or browser exceptions observed.                                                                                          |

**Result:** 464 tests in 33 files passed on disposable PostgreSQL 17. All 31 type-check tasks, lint and the starter production build passed.

**Rollout / still needs people:** no migration, role changes or deployment. The guide reflects implemented behavior, not live tasks or a signed-off business procedure. Owners should confirm real assignments and policies. In particular, HR can notify a manager without granting leave decision permission.

## Phase 2K · My Work

24 December 2026 · [Design](./specs/2026-12-24-my-work-design.md) · [Test plan](./plans/2026-12-24-my-work.md) · [Queue tests](../../tests/integration/my-work.test.ts) · [Site checks](../../tests/integration/dashboard.test.ts)

| Decision                | Evidence                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Queue              | Compared an [owner](./desk/my-work-owner.png) and [employee](./desk/my-work-mobile.png) in the same synthetic business. Verified assigned open tasks, a switch between two organizations, hidden modules, leave decisions excluding the viewer's own and omission of private leave reasons.                         |
| D2 · Action rights      | A review moved to the next approver after a decision. Location grants separated the clerk, reviewer and operator. Revoking the requester's grant removed a delegated completion. In Chromium a member approved a stock difference; the owner's queue gained one completion and lost it after the count was applied. |
| D3 · Exact destinations | Verified the task route and highlighted HR, review and completion targets. Approved a synthetic expense from the targeted Inbox entry, then returned through Desk and verified the queue shrank. A decision behind 201 unrelated requests and an approved count behind 20 newer requests stayed reachable.          |
| D4 · Finding work       | Checked business-day ordering, 20-row pages, invalid parameters, filters, search and clearing an empty result. Chromium production build at 320, 390 and 1360 px including keyboard navigation and [dark mode](./desk/my-work-dark.png).                                                                            |

**Result:** 468 tests passed in 34 files on disposable PostgreSQL 17. All 31 type-check tasks, lint, production build and the three isolated retail service workflows passed.

**Rollout / still needs people:** no new migration, deployment or live data changes. Owners still configure roles, sites and approval policy. The queue is a snapshot at page load, not a reservation. The original action revalidates the request and may refuse it if another user acted or the transaction changed. Search and pagination operate on authorized results on the server; large production backlogs were not load-tested.

## Phase 2L · Notification Center

24 December 2026 · [Design](./specs/2026-12-24-notification-center-design.md) · [Test plan](./plans/2026-12-24-notification-center.md) · [Integration tests](../../tests/integration/notification-center.test.ts)

| Decision               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1 · Live reminders    | Compared the [owner](./desk/notifications-owner.png) and [employee](./desk/notifications-mobile.png) in a synthetic shop. The bell opened the review queue. Overdue tasks opened My Work. Tests excluded today's tasks, other assignees, own leave, closed work and decided reviews. Repeated reads created no notifications.                                                                                                                                                                                                                                                              |
| D2 · Personal controls | Snoozed until tomorrow in Chromium, reloaded, checked [settings](./desk/notifications-settings.png) and restored the reminder. Tested one- and seven-day snoozes across Manila midnight, off/on, invalid choices, disabled modules and stale writes after switching organizations.                                                                                                                                                                                                                                                                                                         |
| D3 · Safety            | Membership and visibility are checked by the [server](../../apps/starter/src/lib/notification-center.ts); the existing [workspace preference key and foreign key](../../packages/db/drizzle/0041_workspace_preferences.sql) scope storage. Tested a newly site-limited admin: old aggregate stock alerts disappeared from rows and counts, bulk read skipped them and both retail notice types skipped new in-app and email delivery. Leave reasons stay in HR. New request messages omit reasons, and old reasons are excluded from display and search without rewriting historical rows. |
| D4 · History           | Tested 101 alerts, literal search, pagination and hidden types. Chromium checked an empty search and recovery, the Important filter, marking one and all read, bell count changes, preserving actionable reminders and opening a mobile task. Checked 320, 390 and 1360 px and [dark mode](./desk/notifications-dark.png).                                                                                                                                                                                                                                                                 |

**Result:** 473 tests passed in 35 files on disposable PostgreSQL 17. All 31 type-check tasks, lint, production build and the isolated Inventory, POS and combined shop service workflows passed.

**Rollout:** no new migration beyond the existing workspace preferences prerequisite. In-app reminders refresh when the bell opens or the center loads, and every minute while the center is visible. The badge counts unread messages only. Important means unread low stock, drawer variance, order cancellation or booking cancellation notices, not a fresh stock or ledger calculation. Existing channel settings control event delivery; there is no new timer for outbound email. No deployment, external delivery or live database changes.

## Phase 2M · Global Search

24 December 2026 · [Design](./specs/2026-12-24-global-search-design.md) · [Test plan](./plans/2026-12-24-global-search.md) · [Integration tests](../../tests/integration/global-search.test.ts)

| Decision             | Evidence                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · One entry point | Compared an [owner](./desk/search-owner.png) with an [employee](./desk/search-mobile.png) in one synthetic business. Opened via the search button and Ctrl+K. Checked categories, Pages without a network lookup, arrows, Enter, Escape, pagination and clearing on close.                                                                                                                                      |
| D2 · Authority       | The [server](../../apps/starter/src/lib/global-search.ts) filters every source before ranking. Tests exercised a switched organization, invalid inputs, disabled modules, a register grant and its revocation, owner vs own-only expenses, and full staff vs active directory access. Private notes, file storage keys and invoice tokens are not searchable. Customer-name joins disappear without CRM access. |
| D3 · Finding records | Exercised the [full source registry](../../apps/starter/src/config/search.ts), exact SKU ranking, literal punctuation, barcode matching, invoice numbers, customer names and three pages of results. Checked a standalone POS service and restricted receipts without Inventory. In Chromium, opened an inventory product, POS service, task and staff directory.                                               |
| D4 · Fresh results   | Verified a one-character query made no record request. Delayed an earlier response and checked that it did not replace a later match. Simulated a failed request and recovered through Retry. Checked 320, 390 and 1360 px, including [dark mode](./desk/search-dark.png).                                                                                                                                      |

**Result:** 477 integration tests passed in 36 files on disposable PostgreSQL 17. All 31 type-check tasks, lint, the production build and isolated Inventory, POS and combined shop service workflows passed.

**Rollout:** no new migrations, background indexing, live data changes or deployment. File matches use metadata, not document contents. The API returns 12 records per page; page shortcuts are local and separate. Representative production volumes were not load-tested.

## Phase 2N · Quick Create

24 December 2026 · [Design](./specs/2026-12-24-quick-create-design.md) · [Test plan](./plans/2026-12-24-quick-create.md) · [Integration tests](../../tests/integration/quick-create.test.ts)

- **D1 · Access.** Compared the [owner menu](./desk/quick-create-owner.png) with a [member on mobile](./desk/quick-create-staff.png). An Inventory + POS business offered only Product to the owner and no choices to a read-only member. Checked direct requests, disabled modules and a restricted inventory profile.
- **D2 · Forms.** Added the first customer from a blank invoice, verified automatic selection and saved the [draft](./desk/quick-create-invoice.png). Verified business dates, currency defaults, customer owner selection and the standalone quote form.
- **D3 · Writes.** Rejected stale business IDs for all five actions. Verified a draft with no issued number, a self-assigned task and a [staff expense](./desk/quick-create-expense.png) submitted for approval.
- **D4 · Return.** In production Chromium, verified keyboard access, Escape, focus return, cancel, inline validation, all five record destinations, the dashboard query and unsaved text on an underlying customer form. Checked 320, 390, 768 and 1360 px.

**Result:** 480 integration tests passed in 37 files on disposable PostgreSQL 17. All 31 type-check tasks, lint, production build and isolated Inventory, POS and combined shop service workflows passed. No schema migration or deployment.

## Shared dropdowns · 24 December 2026

[UI kit and usage](../../packages/ui/README.md#dropdowns) · [Regression tests](../../tests/integration/dropdowns.test.ts) · [Desk Search](./desk/dropdown-search.png) · [Mobile dark theme](./desk/dropdown-mobile.png)

All five remaining browser controls migrated: Search category, reminder settings, public form choices and the editable product and expense categories. Action menus share row and panel styles with value pickers, but keep menu behavior. A source check flags direct browser controls or new standalone menu implementations outside the UI package.

- Production Chromium: checked filtering, no matches, disabled rows, keyboard selection, Escape inside dialogs, reminder changes and required public form submission. Saved a custom expense category, created a product with a new category, selected that suggestion on a new form and checked reset.
- Desktop (1280 px) and mobile (320 px): checked viewport bounds in Search, Quick Create and the UI kit, including dark mode.
- 483 tests passed in 38 files on disposable PostgreSQL. All 31 type checks, lint and the production build passed. No migration or deployment.

## Shared date picker · 24 December 2026

[Usage](../../packages/ui/README.md#datepicker) · [Date checks](../../tests/integration/calendar.test.ts) · [Shared-control guard](../../tests/integration/dropdowns.test.ts)

- Audit log dates, public forms, booking dates, CRM activities and booking time off now use the shared calendar. Date-and-time fields submit a single local timestamp. No change to standalone time inputs.
- Verified month and searchable year jumps, leap-day navigation, inclusive limits, rapid keyboard selection across months, reset, required-field recovery and nested Escape in [Quick Create](./desk/calendar-invoice.png). Used a Los Angeles browser and a Manila business to check **Today** against the invoice date.
- Verified audit query and clear, leave date synchronization and half-day visibility, saving a CRM activity and booking time off, staff booking selection, [public booking limits at 360 px](./desk/calendar-booking.png) and [public form submission at 320 px in dark mode](./desk/calendar-dark.png).
- 487 tests passed in 39 files on disposable PostgreSQL. All 31 type checks, lint and the production build passed. No deployment or database migration.

## Shared confirmations · 24 December 2026

[Usage](../../packages/ui/README.md#confirm-and-prompt) · [Decision checks](../../tests/integration/confirmations.test.ts) · [Shared-control guard](../../tests/integration/dropdowns.test.ts)

- Production Chromium, disposable organization: verified safe initial focus for destructive actions, cancellation, focus return, blank-reason validation and keyboard submission in the UI kit.
- Cancelled a [Quick Create expense](./desk/confirm-expense.png) with Escape, checked the values remained and no write was sent, then submitted by keyboard and confirmed once. Tested [role changes at 320 px in dark mode](./desk/confirm-role.png), including restoring the original selection on cancellation and sending one role update on acceptance. Checked a long email for horizontal overflow.
- Opened a POS shift, cancelled clearing the cart, pressed Escape immediately after opening the checkout confirmation, then completed one sale. Cancelled and accepted stock receipt, checked quantities, and cancelled sign-out from the account menu.
- [Refund](./desk/confirm-refund.png): checked both restock choices, double submission, cancellation with no request and one confirmed refund with stock returned.
- 490 tests passed in 40 files on disposable PostgreSQL. All 31 type checks and the production build passed. No deployment or database migration.

## Shared notifications · 24 December 2026

[Usage](../../packages/ui/README.md#toasts) · [Action tests](../../tests/integration/toasts.test.ts) · [Shared-control guard](../../tests/integration/dropdowns.test.ts)

- Replaced 16 browser alerts across CRM, Files, Inventory, Invoicing and Tasks. Standalone actions report failures through the shared notifier. Forms retain inline field errors. A finalized invoice without the requested email delivery is a warning, not a successful send.
- Production Chromium: verified [four notification types](./desk/toasts.png), duplicate collapse, keyboard dismissal, undo, focus and hover pause, expiration and offline recovery. An error remains in the accessibility tree when a modal is open. Verified [dark mode at 320 px](./desk/toasts-mobile.png) and keyboard access to a scrollable stack with a long unbroken message.
- Archived and restored stock, finalized an invoice and deleted a draft without a redirect error. A negative stock quantity showed only a field error. A failed task request rolled back the checkbox. A product receiving stock during deletion stayed intact with one actionable error.
- 495 tests passed in 41 files on disposable PostgreSQL. All 31 type checks, lint and the production build passed. No migration or deployment.

## Shared record tables · 24 December 2026

[Usage](../../packages/ui/README.md#data-tables) · [Integration tests](../../tests/integration/data-table.test.ts) · [Columns](./desk/table-columns.png) · [Selection](./desk/table-bulk.png) · [Mobile](./desk/table-mobile.png)

- The production build served 22 record screens plus the UI kit sample in Chromium. Checked each at desktop and phone widths, including the employee directory, form responses, audit and event logs. Document lines, reports, time grids and permission matrices retain their purpose-specific layouts.
- With 29 products, checked whole-list price sorting, next page, search and filter reset, remembered column preferences and page-local selection. Canceled an archive, archived and restored three products, checked the single-record menu and downloaded only the selected customer. As a member, verified no product edit/archive controls, private HR columns or employee record links.
- PostgreSQL tests cover stable ordering, literal search, filtered totals, stock movement CSV, selected customer export, staff directory privacy, authorization after a business or module change, and rollback on a stale or foreign selection. All 502 tests in 42 files, 31 type checks, lint and the production build passed. Disposable databases only; no deployment or migration.

## Shared record forms · 24 December 2026

[Usage](../../packages/ui/README.md#record-forms) · [Tests](../../tests/integration/form-controls.test.ts) · [Product validation](./desk/form-product.png) · [Phone](./desk/form-mobile.png) · [Draft in progress](./desk/form-draft.png)

- Migrated 77 client form instances, plus the Settings → UI kit demo. Sixteen component files use the same module action hook. Search/filter forms retain URL submission. The native New form server action uses the shared submit button.
- Production Chromium: checked 21 routes at desktop and phone widths, including prerequisite and empty states. Verified inline field descriptions, first-error focus, correcting and saving a customer and product, duplicate SKU handling, preserving input after a dropped request, retry, standalone and quick-create cancellation, and UI kit reset.
- A delayed product write stayed at one POST after a second Enter. Canceling purchase approval kept the draft, and saving it showed progress on the draft button alone. A confirmed negative expense focused the amount without clearing the description. The native form creation redirect worked.
- All 506 tests in 43 files passed on disposable PostgreSQL. All 31 type checks, lint, whitespace checks and the production build passed. No migrations or deployment.

## Shared modals and drawers · 24 December 2026

- [Quick view](./desk/record-preview.png) uses the same server-authorized cells as the 22 business registers and the UI kit sample. Customers and Inventory also support [create](./desk/record-create.png) and [edit](./desk/record-edit.png) without leaving the list. Full-page routes remain available.
- Chromium against the production build: confirmed filtered inventory edits, nested picker Escape, duplicate SKU recovery, single submission and dismissal protection during a delayed write, focus restoration, customer and product creation, both full-page editors, and a member’s read-only product preview. Checked [phone layout](./desk/record-mobile.png) at 390×844.
- Checked the Desk quick-create menu, overview customization, CRM deal dialog, UI kit examples, POS cash in/out, close-shift and custom-item dialogs, and payment cancellation with the cart intact. No live payments or deployment.
- [Editor access tests](../../tests/integration/quick-create.test.ts) cover stale business context, foreign IDs, disabled modules, invalid IDs and insufficient roles. All 507 tests in 43 files passed on disposable PostgreSQL, along with 31 type checks, lint, whitespace checks and the production build.

## Shared loading, empty and error states · 24 December 2026

- The signed-in workspace has a shared route fallback. All 22 business registers and the UI kit sample distinguish [loading](./desk/states-loading.png), [empty records](./desk/states-empty.png), [no matches](./desk/states-search.png) and out-of-range pages. Resetting list filters preserved sorting. Checked the separate date/filter form on stock movements.
- Chromium on the production build: checked 36 routes at 390px for page errors and horizontal overflow. Verified [dark mode](./desk/states-dark.png), reduced motion, keyboard notification retry, command search, a dropped form load and retry, UI kit examples, role-specific POS guidance and recovery from a missing page.
- Both staff and public booking forms recovered from failed availability reads without submitting a booking. A [failed lookup](./desk/states-error.png) no longer looks fully booked. Checked a valid empty day and a delayed response after switching dates; the stale result was ignored. [Response tests](../../tests/integration/booking-times.test.ts) cover valid, failed and malformed payloads.
- All 509 tests in 44 files passed on disposable PostgreSQL. All 31 type checks, lint, whitespace checks and the production build passed. No deployment or changes to a live database.

## Shared record details · 24 December 2026

- [Overview](./desk/detail-overview.png), [Activity in Inventory + POS](./desk/detail-retail.png), [Attachments](./desk/detail-mobile.png) and [audit History](./desk/detail-auditmobile.png). [Usage](../../packages/ui/README.md#record-details) and an interactive example in Settings → UI kit.
- Checked 20 signed-in detail routes in production Chromium at 390px and desktop widths: customers, products, tasks, projects, invoices, orders, bookings, memberships, employees, jobs, expenses, bills, purchase orders, requisitions, suppliers, recipes, work orders, [sales](./desk/detail-salemobile.png), shifts and POS catalog items. Switched through all available tabs on mobile without page overflow. Catalog items omit Activity because they have no activity feed.
- Checked keyboard navigation, Back, deep links, reload, unrelated query parameters, preservation of a stock entry draft, upload and download, Files visibility, and isolation between records. A member opening History and a shop without Files opening Attachments both fell back to Overview without receiving the restricted panel.
- [Integration coverage](../../tests/integration/record-detail.test.ts) includes foreign targets, module changes, direct file routes, listing, search, HR and expense privacy, and register revocation. All 512 tests in 45 files, 31 type checks, lint, whitespace checks and production build passed.
- Isolated PostgreSQL only. Browser fixtures used a temporary variant of the demo data because the stock seeder encountered an existing features row and an invalid approval decision. Expense views used an independent fixture. No changes to the seeder, production data, schema or deployment.

## Shared status badges and workflow progress · 24 December 2026

- [Shared components](../../packages/ui/README.md#status-and-workflow) and [UI kit examples](./desk/progress-badges.png). The record path is read-only and separate from approval decisions.
- Production Chromium: 38 example records across 11 paths (expenses, purchase orders and requests, bills, jobs, work orders, sales orders, tasks, POS sales, bookings, invoices including quotes). Checked one current step at 1400px and in the expanded path at 390px, including [partial delivery](./desk/progress-mobile.png) and [rejection with its reason](./desk/progress-rejected.png). Verified Enter/Space disclosure and checked 20 other routes in phone dark mode for page errors and overflow.
- The [demo seeder](../../apps/starter/scripts/seed-demo.mts) now handles an existing features row and records each decision while its step is pending. Tested on disposable PostgreSQL. A [pending second review](./desk/progress-expense.png) became [posted](./desk/progress-posted.png) after owner confirmation in Approvals. Both decision makers remained visible.
- [Projection tests](../../tests/integration/workflow-progress.test.ts) exercise optional stages, automatic approvals, premature endings and non-linear payment paths. All 517 tests in 46 files, 31 type checks, lint, whitespace and the production build passed. No deployment, live data or schema changes.

## Business document printing and PDF downloads · 24 December 2026

- [Usage and extension guide](../../packages/ui/README.md#business-document-printing), [branding controls](./desk/print-branding.png), [standalone preview](./desk/print-preview.png). Examples from the demo business: [A4 invoice](./desk/print-invoice.pdf) and [80 mm receipt with a partial refund](./desk/print-receipt.pdf).
- Production Chromium on disposable PostgreSQL: followed the detail links for invoices, quotes, sales and purchase orders, receipts and shifts. Downloaded and rendered all six PDFs. Checked desktop, 390 px and 375 px dark-mode previews, logo upload and removal, anonymous invoice download, sign-in for a private preview, print button and once-only receipt auto-print. Browser print was checked via Chromium print emulation, not physical hardware.
- A 60-line PHP invoice including a long unbroken identifier retained all rows, repeated column headings, ₱31,802.40 total, and final notes and footer together across three numbered A4 pages. Verified PDF text and page dimensions with Poppler and inspected the rendered pages.
- [Tests](../../tests/integration/document-print.test.ts) cover business isolation, register revocation in POS-only mode, record and token access, drafts, payment instructions, voids, disabled modules and branding validation. All 520 tests in 47 files passed, as did 31 type checks, lint and production build. No deployment or schema changes.

## Shared spreadsheet transfers · 24 December 2026

- [Usage and integration guide](../../packages/ui/README.md#excel-and-csv) · [Export menu](./desk/sheet-export.png) · [Product preview](./desk/sheet-excel-preview.png) · [Invalid row on mobile](./desk/sheet-error-mobile.png) · [Dark-mode POS import](./desk/sheet-pos-mobile.png).
- In production Chromium against disposable PostgreSQL, downloaded CSV and parsed Excel files for customers, inventory products, stock movements, POS catalog, dashboard, HR timesheets, form responses and the audit log. Verified selected-row Excel downloads for customers and products. Confirmed both template formats, cancelled a confirmation, corrected a failed preview and imported CSV data into all three supported destinations.
- Imported an Excel product batch and filtered and re-exported one row. Confirmed a numeric PHP price, leading zeroes on the SKU and barcode and zero opening quantity. No real business records or schema changes.
- [Integration coverage](../../tests/integration/spreadsheet.test.ts) includes concurrent retries, duplicate and malformed input, spreadsheet text safety, scoped exports, permissions, disabled modules, business switching, POS-only setup, prices, stock isolation and audit records. 525 tests across 48 files passed, plus 31 type checks, lint, whitespace and production build.

## Per-business custom fields · 24 December 2026

- [Usage and integration](../../packages/ui/README.md#custom-fields) · [Settings](./desk/fields-settings.png) · [Mobile quick create](./desk/fields-drawer-mobile.png) · [Customer record](./desk/fields-record.png).
- Ran a production build locally against disposable PostgreSQL. In Chromium, configured all five field types, checked required validation, saved customer and product values and edited a POS item's values. Moved and renamed a field. Archived it, verified the customer export omitted the hidden value, then restored it and checked the saved value on the record. Checked CSV templates and exports for all three record types.
- [Integration tests](../../tests/integration/custom-fields.test.ts) cover roles, business switching, disabled modules, conflicting edits, rollback, archive preservation, typed answers, imports, exports and stock conversion. [SQL tests](../../tests/sql/custom-fields.sql) exercise same-business references, invalid keys, archived writes and module guards directly.
- 532 tests in 49 files passed, plus 31 type checks, lint, whitespace, production build and the standalone inventory, POS and combined shop workflow checks. [Migration 0042](../../packages/db/drizzle/0042_custom_fields.sql) was tested on disposable databases only.

## Inventory and POS · trading day checks · 24 December 2026

- [Item catalog](./desk/retail-catalog.png) · [Mobile catalog](./desk/retail-catalog-mobile.png) · [Repricing an open basket](./desk/retail-new-price.png) · [Count after an intervening sale](./desk/retail-stale-count.png).
- [Trading day tests](../../tests/integration/retail-day.test.ts) reproduced three failures before the fix: a stale location count, an old POS price and a changed basket total. Additional cases cover permissions, tenant switches, disabled POS, invalid prices, duplicate barcodes, simultaneous archives, historical receipts and sale retries.
- With a production build on disposable PostgreSQL, edited a price, confirmed it, archived, restored and searched by barcode in Chromium. In a second tab, an old basket was rejected, refreshed and repriced from $6.25 to $6.50 without rebuilding the sale. The cashier could not charge the old amount after refreshing. The corrected payment created one receipt.
- In a shop with only Inventory and POS enabled, scanned a shared barcode while a category was selected. Both matches appeared without adding either. A $24.50 mixed sale reduced tracked bags from 11 to 10. The stock count opened in another tab before the sale could not restore the sold bag.
- 537 tests passed across 50 files, plus 31 type checks, lint, whitespace and production build. Fresh standalone [Inventory](../../tests/scripts/verify-inventory.mjs), [POS](../../tests/scripts/verify-pos.mjs) and [Shop](../../tests/scripts/verify-shop.mjs) service workflows passed, including reviewed variances, refunds of archived items and drawer reconciliation. These are package checks, not three separate web deployments. No new migration for this change.

## Purchasing through payment · 24 December 2026

- [Ten integration cases](../../tests/integration/procure-to-pay.test.ts) run with Purchasing, Inventory and Payables enabled, without CRM or POS. A reviewer other than the requester approves the order and bill. Rejected goods do not increase stock. A held or pending bill cannot be paid. Tests cover location access, disabled Inventory, changed retries, stale submissions, blocked invoices, policy changes, cancellation and concurrent payment corrections.
- In Chromium against a production build and disposable PostgreSQL 17, added a [supplier and price](./desk/buying-supplier.png). The product picker originally overlapped unit cost at 1280 px. After separating the rows, it opened at 390, 768, 1024, 1280 and 1440 px. The new order inherited the $6.50 price and 14-day terms. An [invoice for 3 kg](./desk/buying-hold.png) went on hold with only 2 kg received. After receiving 1 kg more, checking again allowed the $19.50 payment.
- On a separate 10 kg order, [receiving 6 kg and rejecting 1 kg](./desk/buying-order.png) left 4 kg due and $30 ready to bill. The [partial payment form](./desk/buying-bill-mobile.png) reset to $20 after paying $10. Stale tabs could not repeat a delivery or payment. The remaining 4 kg became a second $20 invoice. Both invoices were paid; the original order link no longer offered another bill.
- Reconciled both orders to 13 kg in stock and five outgoing ledger entries totaling $69.50. All 547 tests across 51 files, 31 type checks, lint, whitespace and the production build passed. No new migration or deployment.

## Sales orders through customer payment · 24 December 2026

- [Ten integration cases](../../tests/integration/order-to-cash.test.ts) cover role separation, disabled modules and location assignments, simultaneous invoicing, linked drafts and void replacements, stale submissions, payment retries, concurrent corrections and payment versus voiding. A member could fulfill and prepare a draft but not finalize it or collect money. Sales uses role-based confirmation, not Purchasing’s multi-step approvals.
- In Chromium on a production build, created a [taxed order](./desk/sales-shipping.png) for 2 kg at $20/kg plus 10% tax and a $6 delivery fee. Confirmed, shipped, created the invoice and finalized without email. A [$15 payment](./desk/sales-partial.png) left $35 due on both screens. A stale second tab could not repeat the payment. The [mobile form](./desk/sales-mobile.png) cleared the old reference and suggested $35. Paying that amount closed the balance on the invoice and order. Verified 3 kg left from 5 kg and exactly two incoming ledger entries totaling $50.
- A second order for 4 kg could not ship from the remaining 3 kg. A linked draft prevented order edits and cancellation. Deleting the draft restored both actions. Checked layouts at 390, 768, 1024 and 1280 px.
- Fixed a nondeterministic catalog test that took the first of two identically named products instead of matching its ID. Final run: 557 tests across 52 files, 31 type checks, lint, whitespace and production build passed. Disposable loopback PostgreSQL 17 only, no new migration or deployment.

## Finance overview and reporting · 24 December 2026

- [Five integration cases](../../tests/integration/finance-overview.test.ts) cover partial payments, supplier credits, reversals, a 30-day collection boundary, balances beyond the five-item preview, separate currencies, site and role restrictions, disabled modules, organization isolation, hidden panels and daylight saving.
- In Chromium against a production build, the [current balances](./desk/finance-balances.png) opened the three unpaid invoices (₱16,000 and US$560), two payable bills (₱13,400) and two pending expenses (₱1,840). Paid invoices and approved expenses were excluded. Overdue amounts were ₱9,200 receivable and ₱6,900 payable.
- Changing [30 days](./desk/finance-cash-flow.png) to [7 days on mobile](./desk/finance-cash-mobile.png) kept the balances unchanged. The seven-day PHP report showed ₱49,360 in, ₱11,430 out and ₱37,930 net. All 14 daily rows across both currencies matched CSV. Downloaded Excel values matched CSV for 7, 30 and 90 days (14, 60 and 180 rows). Checked page width at 390, 768, 1024 and 1280 px.
- 562 tests across 53 files, 31 type checks, lint, whitespace and production build passed. Disposable loopback PostgreSQL only. No new migration or deployment.

## HR, attendance and weekly gross pay · 24 December 2026

- In Chromium on a production build with only HR enabled, an employee clocked in and out. The open shift blocked calculation until clock-out. The employee could request leave and see decisions, but not open payroll or download a manager’s report. Checked 320, 390, 768, 1024 and 1280 px, including the [mobile review](./desk/payroll-mobile.png).
- From [timesheets](./desk/hr-timesheets.png), selected 1.5× overtime. At ₱220/hour, 40 regular hours and 5 overtime hours gave ₱10,450 on screen, in CSV and in Excel. [Two people were excluded](./desk/payroll-review.png) for a missing rate and pending leave. Approving one paid day added ₱7,400 for the employee with 32 worked hours at ₱185/hour. The [new totals](./desk/payroll-after-leave.png) were ₱38,250 and US$450. The old download returned 409. In a separate request, cancelled the [confirmation](./desk/hr-leave-review.png), then declined and verified the employee saw the decision.
- 567 tests across 54 files, 31 type checks, lint, whitespace and production build passed. Disposable loopback PostgreSQL 17 only. No migration or deployment. Payroll is a live estimate; no pay runs were approved, locked or posted.

| Rule                                                          | Enforcement                                                                                                                        | Integration evidence                                                                                                                 | Result |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| Only HR managers with HR enabled can view or export payroll   | [Report access](../../apps/starter/src/lib/payroll.ts) and [download](../../apps/starter/src/app/(app)/hr/payroll/export/route.ts) | [Protects pay data and rejects stale downloads](../../tests/integration/payroll.test.ts)                                             | Passed |
| Exclude unresolved attendance and leave from totals           | [Weekly payroll](../../packages/hr/src/payroll.ts)                                                                                 | [Missing rates, open shifts and conflicts](../../tests/integration/payroll.test.ts)                                                  | Passed |
| Neither leave path permits self-approval or booking conflicts | [HR service](../../packages/hr/src/service.ts)                                                                                     | [Booking conflicts and direct leave](../../tests/integration/connections.test.ts), [self-review](../../tests/integration/hr.test.ts) | Passed |

## Payroll approval, locking and Finance · 24 December 2026

Two HR managers used separate Chromium sessions against a production build and disposable PostgreSQL 17. One submitted five employees. The other opened the week from HR overview, [reviewed](./desk/payroll-approval.png), returned it with a reason, and approved the resubmission. Approval alone left Finance empty. A second return test confirmed that reopening a submission keeps its 1.5× overtime selection. Checked [mobile](./desk/payroll-approval-mobile.png) and desktop at 320, 390, 768, 1024 and 1280 px.

After [recording payment](./desk/payroll-payment.png), another tab could not repeat it. The [paid history](./desk/payroll-paid.png) retained the earlier return and both managers. Excel showed Paid and ₱10,450 for the employee with overtime. [Finance](./desk/payroll-finance.png) and the ledger matched: one ₱38,250 and one US$450 outflow. No bank transfer, deployment or change to a shared database.

| Rule                                                      | Enforcement                                                                                                                  | Test                                                                                        | Result |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------ |
| HR management access and separate approver                | [Action](../../apps/starter/src/app/actions/payroll.ts) and [payroll guard](../../packages/db/drizzle/0043_payroll_runs.sql) | [Unauthorized writes, direct self-approval](../../tests/integration/payroll-rules.sql)      | Passed |
| Reject stale versions, keep approved pay fixed            | [Review and transitions](../../packages/hr/src/payroll-runs.ts)                                                              | [Changed inputs, resubmission, locked export](../../tests/integration/payroll-runs.test.ts) | Passed |
| At most one active run per week, one posting per currency | [Indexes and payment trigger](../../packages/db/drizzle/0043_payroll_runs.sql)                                               | [Concurrent submit and payment](../../tests/integration/payroll-runs.test.ts)               | Passed |
| No direct payroll postings or partial payment state       | [Ledger guard and audit trigger](../../packages/db/drizzle/0043_payroll_runs.sql)                                            | [Direct SQL and simulated ledger failure](../../tests/integration/payroll-rules.sql)        | Passed |

571 tests across 55 files passed, plus 31 type checks, lint, whitespace, Drizzle migration check and production build. Re-ran all nine payroll tests against a fresh schema including the ledger rollback check. The new migration is required before serving this build.

## Event recovery, reconciliation and package boundaries · 24 December 2026

Follow-up to the [ERP comparison](./2026-12-24-erp-comparison.md). Local verification on disposable PostgreSQL 17 databases with synthetic businesses. No schema change, production data access or deployment.

- **Recovery:** [Five tests](../../tests/integration/event-recovery.test.ts) cover ages 13, 14 and 15 days, an old retry already marked due, missing handlers, active and expired leases, concurrent operators, a stale runner finishing late, repeat failures, access and disabled modules. A reviewed expense recovered after 20 days produced one USD −49.95 posting and an operator audit entry. A real browser against a local production build showed the historical failure in **Needs attention**. Cancel left attempt 6 unchanged; confirmation completed attempt 7 and removed the row from that filter. The browser fixture tested a notification, not an external send.
- **Cash and scope:** [Finance](../../tests/integration/finance-overview.test.ts) checks foreign-business corrections, concurrent reversals of a USD 45 receipt and USD 20 supplier payment, open balances, separate currencies and local-day totals. [Retail](../../tests/integration/retail-scope.test.ts) checks lost register access between approval and execution: one authorized refund, +400 and −400 cents, one stock return. [Payroll](../../tests/integration/payroll-runs.test.ts) verifies approval posts nothing and concurrent payment posts once per currency.
- **Database privileges:** After migration by a separate owner, 42 checks across tenancy, module access, connections, retail scope, finance overview, payroll runs and event recovery passed under a non-owner login with public-schema usage, table DML and sequence usage/read, without superuser or RLS bypass. The [payroll fault-injection fixture](../../tests/integration/payroll-rules.sql) cannot install its test trigger as that login; it passed in the full suite and was excluded only from the restricted rerun. Do not grant trigger privileges to the app for this fixture. This is an application-level isolation check, not a claim of database-level tenant isolation.
- **Modularity:** The [package import check](../../tests/integration/package-boundaries.test.ts) guards workspace dependencies, app aliases, relative escapes and cycles. Removed three unused dependency declarations. The [POS stock contract](../../packages/core/src/modules.ts) ties checkout prerequisites to the installer guidance.
- **Checks:** 577 tests passed in 57 files, all 31 type-check tasks passed, lint and the production build passed. Standalone Inventory, standalone POS and combined shop workflows all passed. The shop received 10, sold 3, retried the sale and returned 1, ending with 8 on hand and 200 in the drawer. The [manual](../manual/index.html#support) was repacked and checked in Chromium: 40 chapters and 29 images.

**Before rollout:** verify actual staging grants and scheduled jobs, reconcile representative records against business totals by currency and posting day, and complete the [launch checklist](../manual/index.html#launch). Recovery is targeted, not historical rediscovery. A missing delivery needs investigation; do not replay the business transaction.

## General payroll · 25 December 2026 (local only)

[Design](specs/2026-12-25-payroll-engine-design.md) · [Implementation plan](plans/2026-12-25-payroll-engine.md) · [HR guide](../../packages/hr/README.md)

| Rule                                     | Evidence                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1–2: Calendar, pay and leave            | [Weekly cases](../../tests/integration/payroll.test.ts) plus [period tests](../../tests/integration/payroll-runs.test.ts): prorated annual pay, half-month boundary, weekly overtime across periods and leap February.                                                                                                                                                                           |
| D3: Roles, immutable amounts and posting | [Direct SQL](../../tests/integration/payroll-rules.sql) covers overlapping runs, invalid net, manager checks, legacy cash and journal balance, and rollback on a failed posting. [Action tests](../../tests/integration/payroll-runs.test.ts) include two reviewers, retries, old weekly approval, no cash for fully deducted pay and denied payslips for ordinary members and other businesses. |
| D4: Editable adjustments                 | Tested stale edits, a conflicting draft, currency change, fractional yen and over-deduction. On an isolated local production build, saved then cleared a $25.50 allowance at 375px. On a paid monthly fixture, checked $160 base → $200 gross → $180 net, five balanced journal lines, Print preview and PDF download. Checked at 1340px and 375px.                                              |

**Still needs people.** Before real use, the payroll owner must confirm pay calendar, proration, overtime, withholding and payslip requirements, and how liabilities will be remitted. Release owner: verify backups and apply migrations in sequence through [0046](../../packages/db/drizzle/0046_payroll_periods.sql) to staging before deploying the corresponding build. Check an existing weekly run and a representative new period with two managers. Reconcile against independently calculated amounts. Do not roll back to a gross-only writer after adjusted runs have been created. No hosted database changes, bank transfers or statutory filings were performed.

## Phase 4 · Service collections

25 December 2026 · [Design](specs/2026-12-25-service-collections-design.md) · [Plan](plans/2026-12-25-service-collections.md) · [Integration tests](../../tests/integration/connections.test.ts) · [SQL probes](../../tests/integration/service-collection-rules.sql)

| Decision                         | Evidence                                                                                                                                                                                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1: Completion is not collection | The new assertion failed against the previous automatic receipt. A completed 15.00 visit now posts nothing, keeps its original price after a price and currency change, then settles with 5.00 and 10.00. Free visits and company drafts reject direct collection.                                                  |
| D2: One balance per period       | A deferred period stayed collectible after renewal. Paying it in full left the next period due. Immediate desk receipts, free periods and invoices remain separate. Fractional yen prices fail validation.                                                                                                          |
| D3: Guard receipts               | A race on the same balance accepted one receipt. Tested wrong tenant, disabled module, excess amounts, stale totals and Finance totals. Direct SQL in a rolled-back transaction rejected charge rewrites, bad references, absent actor, wrong customer or currency, missing method and negative or excess receipts. |
| D4: Operator workflow            | Local production build: 1340px booking payment of 10.00 left 25.00 due. At 375px recorded 9.00 on a 29.00 membership, followed the Finance link to the open queue and confirmed the remaining 20.00. Both receipts appeared; the settled period left the queue.                                                     |

Local results: 615 tests in 61 files, 31 typecheck tasks, production build, lint, manual packaging, and Inventory-only, POS-only and Shop workflows passed. No live writes.

**Still needs people.** Release owner: back up the target, apply migrations through [0047](../../packages/db/drizzle/0047_service_collections.sql) on staging, then deploy the matching build. Coordinate cutover: the previous app's automatic payment writer is incompatible with the new guard. Verify a visit and a renewal using staff accounts before production. Business owner: review historical receipts independently; missing snapshots are deliberately not treated as new receivables. These are records of funds received, not a payment gateway or a refund workflow.

## Phase 5 · Production and Jobs

25 December 2026 · local PostgreSQL only. No new migration in this phase.

| Check                           | Result                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Material coverage and valuation | [Production integration tests](../../tests/integration/production.test.ts) cover insufficient inputs, stale manual issues, switching to automatic consumption, cumulative fractional quantities, scrap replacement demand, currency mismatches and conflicting retries. A shortage leaves both the materials and finished stock unchanged. |
| Job issues and reversals        | [Jobs integration tests](../../tests/integration/jobs.test.ts) cover concurrent retries, conflicting and reversed requests, disabled Inventory and permission to return materials. A 3 m issue at $8/m produced one movement and one $24 charge.                                                                                           |
| Location access                 | Both suites deny movements at an unassigned location and succeed after assignment. The application now returns a useful error before the existing stock movement trigger would reject the write.                                                                                                                                           |
| Browser, local production build | Desktop: 30 of 150 loaves absorbed $39 of $195 in issued materials. The shortage message listed both missing ingredients. At 375 px a blocked 20-unit draft survived a manual issue, the stale warning cleared, and posting left 130 units to make. The mobile job form added and reversed $24, restoring the original margin.             |

624 tests in 61 files, 31 typecheck tasks, repository lint, production build, manual packaging and Inventory-only, POS-only and Shop pilot workflows passed. No deployment or live data changes. Prior entries are not rewritten. Before rollout review any existing work orders that show issued costs not assigned to output, especially orders closed early.

## Production foundation and job cards

25 December 2026 · P1–P2 · [Business workflow](2026-12-25-production-workflows.md) · [Plan](plans/2026-12-25-production-expansion.md)

- Local disposable PostgreSQL: applied [0048](../../packages/db/drizzle/0048_shop_floor.sql) through the regression setup. All 642 tests in 63 files passed, including 30 focused Production, shop-floor and Workflow Map tests. All 31 typecheck tasks, lint and the starter production build passed.
- [Shop-floor cases](../../tests/integration/shop-floor.test.ts) cover independent review, rejection, invalidation, missing routes, cross-site assignment, access loss during a timer, downgrade, concurrent release and operator actions, partial handoff and scrap replacement. [SQL checks](../../tests/sql/shop-floor.sql) refuse direct unreviewed release, removing the policy from a draft and editing published settings.
- Six cut units made only six available for drilling. Attempting seven failed. Finished stock stayed at zero until the work order report received six. A separate ten-unit order required one replacement after one scrap.
- Browser checks with synthetic accounts: setup, cards and order detail at 1440 and 375 px. On a local production build, a planner submitted draft revision 3, a different account approved in the Inbox and the planner released it to two cards. A member resumed and paused an assigned card at 375 px without dispatch controls.
- No hosted migration, site activation, production data, physical pilot, restore rehearsal or deployment. For rollout, apply the additive migration before starting the new app. Keep Basic or opt a test business into the two switches independently.

## Production material control

25 December 2026 · P3 · [Plan](plans/2026-12-25-production-materials.md) · [Storekeeper walkthrough](2026-12-25-production-workflows.md#current-workflow--reserve-issue-and-return)

- **Stock protection:** [PostgreSQL scenarios](../../tests/integration/material-control.test.ts) raced two orders for ten units, blocked checkout, ordinary issue and competing automatic consumption, and spent the winner’s own hold in two reports. [Direct SQL](../../tests/sql/material-control.sql) refused changing holds, undercounting, editing history, rewriting totals and cancelling while reserved.
- **Reconciliation:** issued twelve at $2, reported ten, returned two once after a price change and closed at $20. Covered stale revisions, fractional cents, concurrent retries, opt-out, other-site denial and role-specific Workflow map links.
- **Planning:** two demands share one supply. Tested date cutoff, nested recipe scrap, supplier lead time and exclusion of late and other-site deliveries.
- **Local validation:** 647 tests across 64 files, 31 typecheck tasks, lint and production build passed. Standalone Inventory, POS and combined shop workflows passed. Checked setup, Materials & WIP and work order detail in Chromium at 1440 and 375 px without page overflow. On mobile, confirmed release, reserve and unused return, verified the refreshed balances, and checked the due date cutoff.
- **Rollout:** local disposable PostgreSQL only. Apply [0048](../../packages/db/drizzle/0048_shop_floor.sql) then [0049](../../packages/db/drizzle/0049_material_control.sql) before serving the new build. No hosted changes. Tracking defaults off. Settle open holds and WIP before disabling modules or rolling back. Physical pilot, inspection and shop-floor capacity planning are separate.

## Production quality control

25 December 2026 · P4 · [Plan](plans/2026-12-25-production-quality.md) · [Inspection walkthrough](2026-12-25-production-workflows.md#current-workflow--inspection-and-rework)

- **Stock and cost:** [PostgreSQL integration scenarios](../../tests/integration/quality.test.ts) reported ten brackets, received eight, repaired and reinspected one, disposed of one and made a replacement. Eleven blanks consumed, ten receipts by quantity, one scrap, zero held. $60 on receipts plus $6 disposed matches $44 of inputs and $22 of labor. A separate split allocated $12.20 as $4.07 and $8.13.
- **Controls:** [SQL checks](../../tests/sql/quality.sql) refused history edits, direct finished quantity changes, self-inspection and disposal before rejection. Service tests covered competing submissions, changed retries, site restrictions, disabled Inventory, final card limits, policy changes, missing inspectors and short closure. Reports and inspection decisions emitted no output event; retrying a receipt did not duplicate it.
- **Browser:** local production build with synthetic users. Checked setup, queue and order at 1440 and 375 px. A member submitted ten minutes of repair on one unit and could not inspect it. An independent owner passed nine and one, received both on a narrow screen, verified ten received and zero held, and closed the order. The Workflow map offered the member one quality link and the owner four, including the two exception paths.
- **Checks:** 651 tests in 65 files passed. After moving rework and disposal into Other paths, reran the 39 focused tests, all 31 typecheck tasks, lint and the production build successfully. Manual packaged locally.
- **Rollout:** no hosted changes. Apply migrations in order through [0050](../../packages/db/drizzle/0050_production_quality.sql) before starting the new app. Confirm the written standard, site permissions, independent inspector availability and disposal policy with the pilot business before enabling final inspection for new drafts.

## Production · machines, capacity and maintenance

25 December 2026 · P5 · [Plan](plans/2026-12-25-production-equipment.md) · [Operator walkthrough](2026-12-25-production-workflows.md#current-workflow--machine-capacity-and-maintenance)

- **Capacity:** [integration scenarios](../../tests/integration/equipment.test.ts) checked the 35-minute split booking, setup and predecessor timing, a late finish, competing planners, changed suggestions, site restrictions and machine eligibility. [Direct SQL checks](../../tests/sql/equipment.sql) refused duplicate occupancy, overlapping shifts, unauthorized release and deletion.
- **Maintenance:** repeated submissions returned one ticket. A breakdown stopped an assigned timer without handing off units. Clearance alone did not allow restart. Planned service withdrew conflicting and later bookings, left another order intact and posted no stock movement. Switching off scheduling left previously released work accessible.
- **Local checks:** 656 tests across 66 files passed. After adding an order lock at booking and using the database clock, reran all 22 focused equipment, shop-floor, inspection and workflow-map tests. All 31 typecheck tasks and the production build passed. At 375 and 1440 px, checked setup, machines, schedule, cards, order detail and the production workflow on a disposable database. Confirmed booking, release, breakdown and clearance through the browser. Rebuilt the offline manual (43 chapters).
- **Rollout:** no hosted changes. Apply migrations in sequence through [0051](../../packages/db/drizzle/0051_production_equipment.sql) before serving this build. The switch is off by default. Confirm station eligibility, dated UTC shifts and who can clear faults before enabling it. Disabling new bookings for future drafts does not remove existing requirements or clear service tickets.

## Production expansion · Cost and performance

25–26 December 2026 · P6 · [Plan](plans/2026-12-25-production-cost.md) · [Operator walkthrough](2026-12-25-production-workflows.md#current-workflow--cost-and-time-review)

- **Time and access:** [cost scenarios](../../tests/integration/production-cost.test.ts) and [SQL checks](../../tests/sql/production-cost.sql) exercised fixed estimates, independent decisions, a stale review, repeat submission, two separately reviewed batches, site restrictions and hidden costs. Closed attendance was compared without creating pay or adding a punch.
- **Reconciliation:** [quality](../../tests/integration/quality.test.ts) verified $60 held before inspection and $66 incurred = $60 accepted + $6 loss + $0 WIP after repair and replacement, with nine first passes in eleven. [Material returns](../../tests/integration/material-control.test.ts) reduced WIP by the original $4. [Equipment](../../tests/integration/equipment.test.ts) retained utilization through a breakdown.
- **Local checks:** 659 tests across 67 files passed. After adding further costing, return and downtime assertions, all 32 focused tests across six files passed. All 31 typecheck tasks, lint and the production build passed. In a local production build, checked the $66 statement, linked work order and Workflow map at 375 and 1440 px with no horizontal overflow.
- **Rollout:** no hosted changes. Apply migrations in order through [0052](../../packages/db/drizzle/0052_production_cost.sql) before serving the new app. Earlier releases have no estimate. P7 pilot and rollback remain separate from these local checks.

## Production pilot and recovery

26 December 2026 · P7 · [Plan](plans/2026-12-26-production-pilot.md) · [Business walkthrough](2026-12-25-production-workflows.md#current-workflow--pause-and-recover-production) · [Rehearsal command](../../tests/README.md#production-recovery-rehearsal)

**Scope:** local PostgreSQL 17, synthetic records only. No hosted database, customer pilot, production cutover or independent business acceptance.

| Scenario           | Observed result                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Basic              | Created and released an order without a station or route. Before the fix, a stale service call posted output even though the action rejected it. [0053](../../packages/db/drizzle/0053_production_pause.sql) and [SQL checks](../../tests/sql/production-pause.sql) now block changes during the pause. Stock remained four blanks and zero brackets. A delayed low-stock event processed while paused did not create a draft on resume. |
| Standard → Basic   | The next draft needed no route. The original operator retained one of two completed units, resumed the same card after restore and handed off the other unit. Two separate receipts produced two output events.                                                                                                                                                                                                                          |
| Advanced → Basic   | An outstanding review still blocked release. An independent person approved it. Two reported units remained on hold through disabling and re-enabling the module. The reporter could not self-inspect. After restore, the inspector passed both and the receiver retried the same receipt: one movement and one output event.                                                                                                            |
| Upgrade            | A [0047 order](../../tests/sql/production-legacy.sql) completed after applying 0048–0053. No card, review or historical estimate was invented. Repeating the report did not duplicate stock.                                                                                                                                                                                                                                             |
| Backup and restore | [PostgreSQL dump and restore](../../tests/scripts/rehearse-production.mjs) matched 248 rows in 129 tables, including migration records, audit, command keys, events and delivery state. The original Basic submission key still replayed without another posting. [All four orders](../../tests/scripts/verify-production.mjs) reconciled individually: two blanks left, two finished units, $12 accepted, $0 WIP, $0 difference.        |

**Local checks:** 664 tests across 68 files, 31 typecheck tasks, lint and the starter production build passed. In that build at 375 and 1440 px, the owner opened Production setup from Business setup and checked the recovery branch on the Workflow map. The owner saw the $12 statement, the inspector saw the hold, the assigned worker saw the unfinished card and a member limited to another location saw no matching release. No page overflow at either width.

The [CI configuration](../../.github/workflows/ci.yml) now includes this rehearsal. Local results are not a hosted CI result. Before real use, follow the [recovery runbook](../STAGING.md#production-module-recovery) and agree on operators, inspection coverage and acceptance with the business.

## Sales dispatch and migration checks

26 December 2026 · [Sales handoff](2026-12-26-sales-dispatch.md) · [Operator manual](../manual/index.html#orders) · [Migration check](../STAGING.md#read-only-migration-check)

**Synced baseline, not the local changes:** [GitHub Actions](https://github.com/Lawrence1719/coredesk/actions/runs/51813969751) passed for `e3e6ba8`, including two migration starts, Production upgrade/restore, standalone pilots and build. GitHub reported the [Vercel deployment](https://vercel.com/lawrence1719s-projects/coredesk/7EpRgTf6B9XADS8JFGGkHb9TXZ19) completed. Demo sign-in returned 200 and unauthenticated daily cron returned 401. Neither response proves successful scheduling or a migrated database. Neon access was established separately for the [database rollout](#database-rollout-through-0053) below. No authenticated job or new app deployment was run.

- **Migration rehearsal:** On disposable PostgreSQL 17, the [read-only verifier](../../packages/db/verify-migrations.mjs) returned nonzero at 0047 and named exactly 0048–0053. After upgrade, all 54 timestamps and SQL checksums matched. A fresh install and second startup also matched. The separate Production rehearsal completed the historical order, passed all three business scenarios and matched 248 restored rows in 129 tables.
- **Local development:** Read-only inspection found 44 rows through 0043, with historical SQL checksum differences at 0025 and 0032. A schema-only dump without ownership and grants matched a fresh 0043 schema after removing dump session markers. This does not establish why the hashes differ. The [subsequent upgrade](#database-rollout-through-0053) preserved those historical entries.
- **Dispatch:** The [material test](../../tests/integration/material-control.test.ts) adds a hold after the initial check. A stale fulfillment fails without changing the shelf or hold. [Order-to-cash tests](../../tests/integration/order-to-cash.test.ts) cover disabled Inventory, foreign orders, location scope, and read-only versus movement rights in both the map and the action.
- **Browser:** Checked the [saved order](desk/sales-dispatch.png), Workflow map and packaged manual in Chromium at 375 and 1440 px. Workshop showed two free, ten reserved and one short. Fulfill was disabled there. Refreshed, selected Depot and confirmed. One sold issue of three left Depot at zero and Workshop unchanged. The posted order showed Depot and no repeat action.
- **Local checks:** 666 tests passed in 68 files. All 31 typecheck tasks, lint, production build and manual packaging passed. The final focused run covered 41 tests in four files. No new migration, sales hold or partial shipment.

## Database rollout through 0053

26 December 2026 · Migrations from `e3e6ba8` · [Recovery runbook](../STAGING.md#production-module-recovery)

- **Before:** Verified the local development database was at 0043 and both Neon projects were at 0047. Both hosted journals matched the first 48 repository migrations exactly. Created three private custom-format backups outside the repository, verified SHA-256 checksums and restored each to isolated PostgreSQL 17. For vanilla PostgreSQL only, omitted Neon-specific `pg_attver` column settings from the restore stream, not the backups. Rehearsed each upgrade on its restored copy before updating the source.
- **Applied:** Development received 0044–0053. Neon staging (project `coredesk-staging`, branch `production`) received 0048–0053 first, then Neon production (project `coredesk-production`, branch `main`). Both hosted targets passed [the verifier](../../packages/db/verify-migrations.mjs) with 54/54 journal timestamps and checksums. No pending migrations remain on any target.
- **Reconciliation:** Across all three targets, 12 before/after checks matched: counts for organizations, orders in Production, material lines, completions, stock levels, movements, invoices and money entries, plus aggregate on-hand, produced, invoiced and money amounts. No retroactive holds, job cards, estimates or policy assignments appeared. All 988 compared public table/view column signatures, non-extension function definitions, non-internal trigger definitions and table constraints matched a clean 0053 installation.
- **Development exception:** The normalized schema-only dump also matched clean 0053. Strict journal verification still reports the original 0025 and 0032 checksum differences. All newly applied migrations matched. No historical SQL or journal rows were rewritten.
- **After production:** Demo sign-in returned 200 and unauthenticated daily cron returned 401. No hosted business transaction, authenticated cron execution or deployment of the local dispatch changes was performed.

## Automatic references

26 December 2026 · [Workflow](2026-12-26-automatic-references.md) · [17-module coverage](specs/2026-12-26-automatic-numbering-design.md) · [Migration](../../packages/db/drizzle/0054_automatic_references.sql)

- **Development upgrade:** Restored a pre-upgrade 0053 development dump to a separate local database and ran migrations twice. Product rows (144), contact IDs/names/businesses (260), stock movements (2,514) and POS sales (831) matched the source checksums after upgrade. No contacts were backfilled. Applied 0054 to local development: all 144 product SKUs have matching claims, zero ambiguous claims and no consumed new counters. The 0054 hash matches. The normalized schema-only dump matches a clean install.
- **Journal:** Fresh PostgreSQL recorded 55/55 with all checksums matching. The development verifier still exits nonzero for the previously investigated 0025 and 0032 SQL checksums only. No history was rewritten. The hosted upgrade is recorded below.
- **Automated:** 672 tests passed in 69 files, 31 typecheck tasks, lint and production build. [SQL rules](../../tests/sql/automatic-references.sql) and [integration scenarios](../../tests/integration/automatic-references.test.ts) cover automatic series, protected references, independent businesses, simultaneous creates, retries, rollback, retired labels, POS conversion and mixed imports. [Search](../../tests/integration/global-search.test.ts) checks the full Desk, disabled modules and role restrictions. [Payroll](../../tests/integration/payroll-runs.test.ts) checks new payslips and pre-upgrade review.
- **Standalone and recovery:** Generated Inventory, POS and combined shop workflows passed with automatic SKUs. The disposable Production rehearsal upgraded legacy records, restored 262 rows across 132 tables and passed Basic, Standard and Advanced checks.
- **Browser:** On an isolated local production build, saved products with blank SKUs at 375 px and 1440 px. Both detail screens showed their copy controls without horizontal overflow. A POS service took the next shared code. A CSV without an SKU column previewed as automatic, created the fourth code and downloaded its correct source-row mapping.

### Hosted database rollout · 0054

26 December 2026 · Before pushing to main, verified that Neon staging (coredesk-staging, production branch) and production (coredesk-production, main branch) each matched all 54 journal entries through 0053. Backed up both outside the repository, recorded checksums, restored each into isolated PostgreSQL 17 and rehearsed the migration and [SQL contract](../../tests/sql/automatic-references.sql) there.

Applied 0054 to staging first, then production. Both hosted journals matched 55/55 timestamps and checksums. Both had 17 record-reference triggers and two SKU triggers, with no unowned claims or missing current labels. The nine monitored table counts, item labels and document numbers matched their respective pre-upgrade checks. Both hosted catalogs were empty, so populated-label preservation was tested on the development copy. No hosted test transactions or historical backfill were performed.

## Organization pictures · 26 December 2026

- **Scope:** The [business picture workflow](../manual/index.html#account) uses the existing organization logo field. No migration, external photo service or document branding change.
- **Automated:** 675 tests passed in 70 files, 31 typecheck tasks passed, lint and production build passed. [Picture tests](../../tests/integration/organization-pictures.test.ts) check bundled assets, permitted updates, member visibility, rename and reset, cross-organization denial and rejection of unlisted URLs.
- **Browser:** On a local production build with disposable data, verified selection, save, reload, mobile drawer at 375 px, switching between two businesses, keyboard reset, combined rename and photo update, and selection after signing back in. Checked the [settings screenshot](desk/organization-picture.png), search and print layout in both manual editions.

## Organization integrations · 26 December 2026

[Design](specs/2026-12-26-integrations-design.md) · [Owner workflow](../manual/index.html#integrations) · [Setup and contracts](../INTEGRATIONS.md)

| Check                                 | Local result            | Evidence                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1–D2 · business and owner boundaries | Passed                  | [SQL guard tests](../../tests/sql/integrations.sql) reject a non-owner creator, mismatched event, reassignment and reactivation. [Service and route tests](../../tests/integration/integrations.test.ts) reject other organizations, administrators, stale business submissions and wrong key types.                                                                |
| D3 · upgrade and compatibility        | Passed locally          | Applied migrations twice on isolated PostgreSQL, then verified 56/56 timestamps and checksums through [0055](../../packages/db/drizzle/0055_integrations.sql). Production rehearsal restored 263 rows in 136 tables and passed Basic, Standard and Advanced. Standalone Inventory, POS and combined shop workflows passed.                                          |
| D4–D5 · app keys, delivery and orders | Passed locally          | Concurrent event writers and disjoint cursor pages, signed webhook with two workers, targeted retry, disabled sources, concurrent order replay and draft-only creation. No key or digest in the settings or audit projection.                                                                                                                                       |
| External services                     | Built, needs live setup | Simulated Google, Stripe, Slack, Resend and webhook responses. Checked record revision, duplicate Google sends, payment field selection, delivery failures and secret redaction. No live account or external recipient used.                                                                                                                                        |
| Browser and manual                    | Passed locally          | Production build at 1320 and 375 px, dark and light: [directory](desk/integrations.png), provider setup, creation, one-time key, refresh, activity and revocation. HTTP feed returned a selected sale fixture, excluded a stock notice and refused the revoked key. Both manual editions passed direct-link, search, screenshot, keyboard, mobile and print checks. |

Final local run: **684 tests in 71 files**, all 31 typecheck tasks, stack check, lint and production build passed.

### Still needs people

- Provider administrator and business owner: approve recipients, configure isolated test credentials and test round trips before granting live access. Google is a manual one-way copy; Stripe only reads payments. Review retry volume and scheduler frequency with the operator.

## CoreDesk AI · 26 December 2026

[Design](specs/2026-12-26-coredesk-ai-design.md) · [Business workflow](../manual/index.html#coredesk-ai) · [Provider setup](../INTEGRATIONS.md#coredesk-ai)

| Check                       | Result         | Evidence                                                                                                                                                                                                                                                             |
| --------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1–D2 · owner configuration | Passed locally | AI absent by default. Business-specific provider choices, stale changes and unauthorized grants tested. Switching provider or allowance requires renewed consent.                                                                                                    |
| D3 · permission boundaries  | Passed locally | [Integration tests](../../tests/integration/coredesk-ai.test.ts) cover all 17 modules, disabled sources, role/page denial and a real two-location stock clerk whose access is then removed. Both provider transports simulated.                                      |
| D4 · reservations           | Passed locally | [SQL tests](../../tests/sql/coredesk-ai.sql) check membership, immutable reservations, grants, budget, duplicate briefs and disable. Concurrent requests admitted only one at the limit. Failed attempts count. Browser confirmed the limit error after re-enabling. |
| D5 · answers and drafts     | Passed locally | Local production build: owner setup, [source links and figures](desk/coredesk-ai.png), editable task review and confirmation, resulting task, Escape, disable and narrow-screen checks at 375 and 320 px. Checked that the ledger had no interactive answers.        |
| D6 · worker                 | Passed locally | Concurrent daily runs sent once; quiet stock skipped. Low-stock brief used Inventory only and disappeared when the source was disabled.                                                                                                                              |
| Upgrade                     | Passed locally | Applied migrations twice and verified 57/57 timestamps and checksums through [0056](../../packages/db/drizzle/0056_coredesk_ai.sql). Production module backup/restore matched 264 rows in 138 tables, all three pilots passed.                                       |

Final local run: **692 tests in 72 files**, 31 typecheck tasks, stack check, lint, production build and offline manual pack (45 chapters, 32 images) passed.

### Still needs people

- Business owner and operator: choose a provider, confirm retention and cost controls, configure the organization's credentials, and test with synthetic data before granting access. Confirm the scheduler and actual provider responses in staging. No live AI requests were made during local verification.

### Hosted database rollout · 0055–0056

26 December 2026 · Before pushing to main, verified the first 55 journal entries on Neon staging and production. Saved private, checksummed backups outside the repository. Restored each into an isolated PostgreSQL 17 database, rehearsed both migrations, then passed the [Integrations](../../tests/sql/integrations.sql) and [AI](../../tests/sql/coredesk-ai.sql) SQL contracts on each restore.

Applied 0055 and 0056 to staging first, then production. Both hosted databases matched all **57/57** journal timestamps and checksums. Verified seven enabled integration and AI triggers, six empty new tables, unchanged counts for nine business tables and unchanged product labels and document numbers. No app connections, AI grants or provider calls were created by the rollout.

## Shared Contacts

26 December 2026 · [Design](specs/2026-12-26-contacts-design.md) · [Delivery plan](plans/2026-12-26-contacts.md) · [Business workflow](../manual/index.html#contacts)

| Decision                    | Result         | Evidence                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · shared identity        | Passed locally | [Integration tests](../../tests/integration/contacts.test.ts) show one row for both roles, a retained code after adding the customer role, and no second promotion. A direct Sales lookup previously returned a supplier-only record; the regression now rejects that lookup until promotion.                                                                                                               |
| D2 · visibility             | Passed locally | Other businesses, disabled modules, a hidden linked primary, representatives, tags, notes, exports and restricted roles tested. Partial payments left USD 110 receivable and PHP 20 payable; disabling the relevant modules removed both totals and the invoice link.                                                                                                                                       |
| D3 · reversible review      | Passed locally | The owner can group a matching pair and separate it without moving source IDs. Stale versions and switched businesses fail. Two simultaneous requests yield one successful merge. Audit entries verified.                                                                                                                                                                                                   |
| D4 · integrity and recovery | Passed locally | [SQL cases](../../tests/sql/contacts.sql) reject self-links, cross-business links, non-owner attribution, chains and retargeting. [0057](../../packages/db/drizzle/0057_contacts_directory.sql) applied after 0056 on disposable PostgreSQL; repeat migration and read-only verification matched 58/58. Basic, Standard and Advanced production rehearsals passed with 265 rows restored across 139 tables. |
| D5 · directory and manual   | Passed locally | Synthetic [overview](desk/contacts.png), optional salutation, address default, CSV and Excel responses, merge and undo, supplier promotion and customer return link checked in the local production build at desktop and phone widths. Both manual editions passed chapter links, zoom, search, mobile layout and print isolation.                                                                          |

Final local run: **699 tests in 73 files**, all 31 typecheck tasks, stack check, lint and production build passed. The offline manual contains 46 chapters and 33 images.

### Hosted database rollout · 0057

26 December 2026 · Neon staging and production matched the first 57 journal entries. Saved private, checksummed backups outside the repository. Restored each to an isolated PostgreSQL 17 database and verified [0057](../../packages/db/drizzle/0057_contacts_directory.sql) and the [Contacts SQL contract](../../tests/sql/contacts.sql) on both restores.

Applied 0057 to staging first, then production. Both hosted databases matched **58/58** timestamps and checksums. Verified the enabled link guard, five validated constraints, unchanged business counts and identifiers, and no automatic links or salutations. Both hosted customer tables were empty at rollout; populated contact behavior was checked with local synthetic records.

### Still needs people

Business owners decide whether a proposed match represents the same business before merging it in Contacts.

## Workspace navigation

26 December 2026 · [Manual](../manual/index.html#desk) · [Desktop example](desk/workspace-navigation.png) · [Regression tests](../../tests/integration/workspace-navigation.test.ts)

- **Access and ordering:** Hidden pages do not leave section headings. Stale, unknown or duplicate favorites cannot add workspaces. Desk and Inbox stay at the top and Settings stays at the bottom. The same filtered list supplies the rail, page sidebar and search.
- **Desktop:** In a local production build with synthetic businesses, opened all 13 workspaces, checked active links, keyboard starring and removal, refresh, folding, last-page return and light/dark layouts. All workspaces fit at 1152 × 720. At 1024 × 480 the middle list scrolled without moving the fixed links.
- **Phone:** At 375 and 320 pixels wide, checked workspace selection, switching pages, unfavoriting, Escape, the close button, and resizing to desktop. At 320 × 440 the active Audit log link scrolled into view on reopening.
- **Preferences:** Verified that another business in the same browser starts with no favorites, switching back restores them, and blocked storage leaves the current session usable. No database or permission changes.
- **Local checks:** 703 tests in 74 files, all 31 typecheck tasks, lint, stack check and production build passed. Checked search, image zoom, links, phone width and print isolation in both manual editions (46 chapters, 34 images).

## System & maintenance

26 December 2026 · [Owner workflow](../manual/index.html#maintenance) · [Decisions](specs/2026-12-26-maintenance-design.md) · [Test cases](../../tests/integration/maintenance.test.ts) · [Preview](desk/system-maintenance.png)

| Decision       | Local result   | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Access    | Passed         | An administrator could neither load the owner projection nor change a window. A request for another active business was rejected. In a production build, checked desktop dark mode, 320 and 375 px mobile layouts, cancel, confirmed pause, the staff notice and early resume. A second open tab picked up both changes on its visibility check.                                                                                         |
| D2 · Health    | Passed         | Unauthenticated daily request returned 401. An authenticated request against synthetic data changed all five rows from Not observed to Finished. Checked failure redaction, overdue and unfinished runs, overlapping jobs and tenant-specific delivery counts.                                                                                                                                                                           |
| D3 · Integrity | Passed locally | A matching email in another business did not count. A second local match appeared once. Checked links and empty code checks with the synthetic catalog. No automated repairs.                                                                                                                                                                                                                                                            |
| D4 · Pause     | Passed         | [SQL cases](../../tests/sql/maintenance.sql) cover owner, duration, cross-business insert/update/delete and reassignment, audit and simulated expiry. Concurrent requests made one transition; a stale resume could not end a newer window. A separate database connection attempting a write during a pending pause waited for commit and then failed. Public form submission returned a generic message and worked again after resume. |
| D5 · Dispatch  | Passed locally | A paused business acquired neither an event lease nor an additional failed webhook attempt. The event ran once after resume. Already claimed work is not cancelled.                                                                                                                                                                                                                                                                      |

Local PostgreSQL 17: clean migration and repeat run matched 59/59 checksums. Rehearsed upgrade from 0047, backup and isolated restore (266 rows, 141 tables), all three Production levels and standalone Inventory, POS and Shop. Passed 711 tests in 75 files, 31 typecheck tasks, lint, stack check and production build. Both manual editions passed search, phone width, screenshot zoom and single-chapter print checks.

### Hosted database rollout · 0058

26 December 2026 · Following the [release checks](../STAGING.md#system--maintenance), verified all 58 prior entries on Neon staging and production. Saved private, checksummed backups outside the repository. Restored each into an isolated PostgreSQL 17 database and ran [0058](../../packages/db/drizzle/0058_system_maintenance.sql) and the [maintenance SQL contract](../../tests/sql/maintenance.sql) on both restores.

Applied 0058 to staging, then production. Both matched **59/59** timestamps and checksums. Verified 115 operational guards, both delivery claim guards, the transition and audit triggers, and all three maintenance constraints. All businesses remained unpaused; sampled business counts, identifiers and labels were unchanged. No hosted scheduler run was triggered.

### Still needs people

Owners should coordinate any outage with staff and review flagged records before changing them.

## In-app manual

26 December 2026 · [Help workflow](../manual/index.html#desk--get-help-without-leaving-your-work) · [Menu example](desk/manual-help.png) · [Regression tests](../../tests/integration/manual.test.ts)

- The local production build served the existing 47 chapters at `/manual`. Signed-out requests for the reader, script and screenshot redirected to sign-in. Unlisted assets and invalid names returned 404. The deployment trace included only the HTML, CSS, JavaScript and 36 published screenshots from the documentation tree.
- Every current navigation page resolves to a chapter. Checked Contacts, Payroll, System & maintenance, the introduction and troubleshooting in new tabs. The original page stayed open. Verified keyboard activation, Escape and focus return. With Ask AI and New both visible, tested the top bar at 11 widths from 320 to 1440 pixels.
- Checked image loading, search, zoom, chapter heading visibility and single-chapter printing. The source HTML and packed offline edition also passed mobile search, zoom and print checks. No database migration is needed.

## Camera scanning

26 December 2026 · [Business workflow](../manual/index.html#scanning) · [Check-in desk](desk/camera-check-in.png) · [Regression tests](../../tests/integration/camera-scan.test.ts)

- A local production build used a disposable PostgreSQL database and synthetic records. Brave received simulated video streams, not a stubbed decode result. No real camera, printer, hosted business, or payment was used. The demo seed stopped at an unrelated guarded ledger insert after creating the required records; production cards were created through the shop-floor services.
- Verified no camera request on page load, permission denial and retry, Escape, late permission after dismissal, and tab hiding. Confirmed video tracks ended. Checked the desk, inventory and catalog lists, till, work orders and job cards at 360 px.
- A member QR recorded one visit. A repeat from the public card hit the normal cooldown. An item label was rejected at check-in and a private card was rejected in product search.
- Scanned a generated SKU label into Inventory and the till. A synthetic EAN-13 filled the Inventory form and the POS add and edit forms. Verified persistence and form reset on creation, a catalog search, a matching sale line from the new label, and no item added for an unknown code. Print media showed the selected label without the workspace.
- Work order and job card QR labels opened their respective permitted views. Checked the single-card filter, return to all cards and an unavailable card. Scanning does not start a timer or post production.
- Verified the new signed-in manual chapter and screenshot. The offline build contains 48 chapters and 37 images. No migration required. Real-device autofocus, lighting, operating-system permissions and physical print quality still need a hardware check.
- Verification: all 717 tests in 77 files passed, as did all 31 typecheck tasks, lint, dependency checks and the starter production build.
- Guide box follow-up: verified the square and wide overlays on simulated portrait and landscape streams at 320, 360, 390, 844 and 1320 px viewport widths. Checked centering against the video bounds, dismissal, permission denial, retry and EAN-13 decoding. The [guide](desk/camera-guide.png) is visual only; decoding still uses the full frame. The refreshed manual has 48 chapters and 38 images.

## Connection status

2 January 2027 · [Delivery plan](plans/2027-01-02-connection-status.md) · [Troubleshooting](../manual/index.html#support) · [Shared UI](../../packages/ui/README.md#connection-status)

- Local checks on a disposable PostgreSQL 17 database: `pnpm lint` (879 files) and all 31 `pnpm typecheck` tasks passed. The full integration suite passed: **737 tests in 81 files**, including [state transitions](../../tests/integration/connection-status.test.ts), [the monitor](../../tests/integration/connection-monitor.test.ts), [the heartbeat](../../tests/integration/ping.test.ts) and the POS sale-key retry tests.
- Passive samples use time to first byte (`responseStart - startTime`), not total duration, so a streamed page whose server render is slow does not count as a slow connection. A regression test keeps a long stream with a fast first byte online. After this change, lint, typecheck and 43 tests in the connection, POS and form suites passed again.
- `pnpm --filter @coredesk/starter build` passed with network access (120 pages); `/api/ping` is listed as dynamic. Against `next start`, `GET /api/ping` returned 204 with `Cache-Control: no-store`.
- **Browser (production build, Chromium, disposable database with the demo seed):**
  - At 1440 px, going offline showed the banner at once and moved the header and sidebar down by the banner height (61 px).
  - Retries backed off at about 4, 7 and 17 s.
  - Reconnecting removed the banner and showed "Back online".
  - With the browser still reporting online but the ping failing, the banner appeared after two failed checks (about 2.3 s). **Retry now** cleared it once the ping answered.
  - With 2.5 s of added latency, "Slow connection" appeared on the third slow reading without a false offline.
  - At 375 px, the pill moved to a second header row and the banner wrapped to 81 px, with no horizontal scrolling.
  - In the POS payment dialog, the offline warning appeared and **Complete sale** stayed enabled.
  - With 4.5 s of latency, "Still saving… Retrying won't charge twice." was absent at 1.5 s and shown at 3.7 s. The sale completed once (one `pos_sale` row).
- **Not verified in a browser:** hidden-tab pausing (covered by the monitor test only), Safari/WebKit and a real slow mobile network. Playwright route delays could not be used in the test harness, so latency came from Chrome network emulation.
