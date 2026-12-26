# Open Mercato and OpenBooks: what to adopt for Desk

**Engineering study · 24 December 2026 · No application changes or deployment**

**Keep the Next.js application and modular packages.** For a shop, the relevant test is whether Inventory and POS work together without making the owner administer an entire ERP. Open Mercato offers good examples of optional connections between modules. OpenBooks offers strong examples of how to keep financial changes consistent under retries and concurrency. Neither requires us to replace the current system.

**Implementation update · 24 December 2026:** The study below records the original behavior. The [targeted recovery fix](../../packages/events/README.md#recover-one-delivery) now handles recorded failures beyond the 14-day window. [Regression tests](../../tests/integration/event-recovery.test.ts) cover historical events and an approved expense. See [verification](./VERIFICATION.md) for the scope of local checks and remaining rollout work. No deployment.

## What was examined

- [Open Mercato snapshot](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/README.md): module declarations, registry generation, feature permissions, task completion, warehouse integration and failed subscriber handling. [Official module guide](https://docs.openmercato.com/framework/modules/overview).
- [OpenBooks snapshot](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/README.md): module boundaries, tenant transactions, financial posting, period controls, SQL checks and integration tests.
- **Ours:** the local working tree, including uncommitted work beyond `0f3230c`. Reviewed code paths and ran selected tests using a fresh disposable PostgreSQL 17 instance. This is not a benchmark, a full security audit or a production readiness certification. The two external projects were inspected, not installed or run.

## 1. Let a business choose its tools

**Open Mercato** lists enabled modules in the [host application](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/apps/mercato/src/modules.ts#L73). Its [registry generator](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/cli/src/lib/generators/module-registry.ts#L192) detects conflicting routes and commands and collects module metadata. The most useful example is [the warehouse–sales integration](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/core/src/modules/wms_sales/index.ts): it declares warehouse management, sales and catalog as requirements, with notifications optional. Neither core domain needs to own every detail of the connection.

**OpenBooks** uses a [dependency manifest](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/engine/src/modules.json) and a [source-level boundary check](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/scripts/check-engine-boundaries.mjs). It checks actual imports, unused declarations, cycles and accidental dependencies on the web layer. These are engineering boundaries, not necessarily modules a customer can buy or enable separately.

**Ours** already distinguishes packages needed to build from features enabled for a business. The [catalog and presets](../../packages/core/src/modules.ts#L179) and [effective settings](../../packages/features/src/index.ts#L35) preserve that distinction. Tasks and Projects even share a package without sharing an activation switch. The retail generator creates a server workspace, not a second Desk application.

**Recommendation:** keep the existing switches. Extend the [catalog tests](../../tests/integration/core.test.ts#L156) with an import check and make one integration declaration identify its required switches, owning service and what happens when it is off. Start with POS and stock, not a marketplace or a new plugin runtime.

A local TypeScript import scan found 122 distinct package-to-package import pairs under package source directories. No undeclared direct workspace package imports were found in that scan. Three dependency declarations had no matching source import: Expenses → Features, Orders → Audit and Production → Approvals. Review these before removal; the scan does not prove that build, packaging or runtime entry points never need them.

**Acceptance:** run Inventory only, untracked POS only and the combined shop. In each profile check the same business through navigation, direct requests, exports, background events and a browser tab left open across a module change. Existing [pilot checks](../../tests/scripts/check-pilots.mjs) and [module access tests](../../tests/integration/module-access.test.ts) provide a starting point.

## 2. Separate permission to act from ownership of a particular request

Open Mercato declares [sales capabilities](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/core/src/modules/sales/acl.ts) and checks more than a broad permission when [completing a workflow task](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/core/src/modules/workflows/api/tasks/%5Bid%5D/complete/route.ts#L113). The task must also be actionable by this user in the correct tenant and organization. The useful pattern is the second check against the actual record, not copying every permission dependency.

Our [account and site checks](../../packages/auth/src/guards.ts#L94), [approval execution checks](../../packages/approvals/src/index.ts#L841) and [retail SQL tests](../../tests/sql/retail-scope.sql) already cover much of this. A reviewed refund must still match the saved request, amount, currency and details. Payroll separately enforces a different reviewer and a distinct payment step in [database rules](../../packages/db/drizzle/0043_payroll_runs.sql#L85).

**Recommendation:** keep request, review and completion separate. For each important action, document who can see it, who can request it, who can decide it, who can execute it and which record state is required. Test access again after reassignment, not just at login. Do not let a confirmation dialog stand in for approval.

**Pilot exercise:** a cashier requests a refund at register A. A supervisor approves it. Before completion, move the operator to register B. The old page must no longer complete the refund. A currently authorized operator at A can complete the unchanged request once; a second attempt must not move money or stock. Verify the same boundaries on receipt, search and export. This is a recommended combined acceptance exercise, not a claim that every permutation was run.

## 3. Recover failed work without repeating the business action

Open Mercato’s [event worker](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/events/src/modules/events/workers/events.worker.ts#L184) can schedule retries for only the failed subscribers when part of a delivery succeeds. Its [tests](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/events/src/modules/events/workers/__tests__/events.worker.test.ts#L432) also exercise failure to enqueue the retry. We already record delivery state per event and subscriber, so we do not need to switch queue systems to get this behavior.

### Confirmed local finding: a manual retry can fall outside the dispatch window

1. Our [normal dispatch query](../../packages/events/src/index.ts#L98) considers only events newer than 14 days, based on the original event time.
2. [Manual retry](../../packages/events/src/index.ts#L184) finds a failed delivery for the organization and sets its next attempt to now. It does not change the original event date or make the dispatch query include that event.
3. The [server action](../../apps/starter/src/app/actions/events.ts#L9) flushes the general queue and returns success without confirming the selected delivery ran. The [event log](../../apps/starter/src/app/%28app%29/settings/events/page.tsx) offers Retry only on a failed row with no next attempt. A stranded row now has a date, so that control can disappear.
4. [Approval subscribers](../../apps/starter/src/lib/events.ts#L65) use this channel to settle expenses, purchase requests, purchase orders and supplier bills. If a delivery failed and an operator returned after the cutoff, the source could stay pending despite a final decision. This is a possible consequence, not an observed incident.

### Reproduction on disposable data

Register a successful test subscriber for `stock.low`. Insert two synthetic events in one test organization with original timestamps 13 and 15 days ago. Insert a failed delivery for each with six attempts and no scheduled retry. Call manual retry for each and dispatch twice. Set timestamps at creation because the event log is append-only.

| Event age | Retry accepted | Observed after dispatch                                           |
| --------- | -------------- | ----------------------------------------------------------------- |
| 13 days   | Yes            | Subscriber ran once; delivery marked done                         |
| 15 days   | Yes            | Subscriber did not run; still failed with a non-null next attempt |

The second pass picked up neither event. The existing [retry regression test](../../tests/integration/foundations.test.ts#L168) covers a recent failure, not this age boundary.

### Proposed fix and release test

Keep the bounded scan for normal discovery. Add a targeted retry keyed by organization, event and subscriber, independent of the discovery window. Reuse the same atomic claim and lease, recheck current authorization and applicable module policy, and record the operator and outcome. If replay is unsafe or the subscriber is no longer registered, give a visible reason and a reconciliation path. Never replay every historical event or recreate the sale to trigger it.

Show queued, completed and failed as different states. Surface overdue work even outside the discovery window. Test 13 days, exactly 14 days and 15 days, two simultaneous operators, a successful sibling subscriber, a disabled module, a missing handler and a change of business. Add a real approval-to-expense exercise: after recovery, one expense is posted once. Until then, reconcile old decisions against their source records and escalate a mismatch rather than submitting another transaction.

## 4. Keep cash tracking and formal accounting distinct

OpenBooks changes an [approved document to posted](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/engine/src/ledger/posting-commit.ts#L268) conditionally in the posting transaction. A competing attempt that no longer matches cannot leave a second committed journal. It also has [database balancing checks](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/schema/migrations/baselines/alpha35.sql#L12969), [tests for independent balances](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/engine/src/ledger/journal-statement-balance.integration.test.ts#L14) and a [closed-period refusal test](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/engine/src/ledger/posting-closed-period.integration.test.ts#L24).

Our [money ledger](../../packages/ledger/src/index.ts#L48) records signed movements in integer minor units. [Database rules](../../packages/db/drizzle/0023_ledger_rules.sql) protect history. The [expense workflow](../../packages/expenses/src/index.ts#L38) conditionally transitions a submitted record before posting. Payroll has its own single posting per run and currency. These are good foundations for cash reporting, not the same thing as a chart of accounts, balanced journals, accrual accounting and a period close.

**Example:** an invoice for 50 with 15 collected leaves 35 receivable. Cash received is 15, not 50. If the 15 payment was entered by mistake, the correction should offset it and restore the receivable. The [payment](../../packages/invoicing/src/service.ts#L803) and [correction](../../packages/invoicing/src/service.ts#L885) legitimately share a reference. A blanket unique key on that reference would reject the correction.

**Before a financial pilot:** reconcile each source, currency and posting day to its underlying records, including partial payments, removals, returns and approved-but-unpaid payroll. Verify that concurrent retries cannot double-post each type of action. Keep identifiers for the original operation and its reversal distinct where deduplication is needed. Label the result cash flow, not profit.

**Later, if customers need full accounting:** add an optional accounting package with account mappings, balanced journal lines, controlled reversals, reconciliations and close/reopen rules. Keep the Inventory + POS installation usable without accounting setup. Do not infer accounting or payroll compliance from another project’s features.

## 5. Protect separation between businesses as the system grows

OpenBooks includes [tenant database tests](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/engine/src/platform/db-rls.integration.test.ts#L100) and [forced row-level security for documents](https://github.com/braedonsaunders/openbooks/blob/09e04134d5d19523a909b17f6c5ac300e260a96d/schema/migrations/baselines/alpha35.sql#L4133). Our starter relies on scoped service queries, organization-aware references and specific database guards. The reviewed migrations did not show a general tenant row-level security policy. That difference alone is not evidence of a data leak.

**Before onboarding unrelated businesses:** rehearse two organizations with similar product names, different employees and different enabled modules. Exercise reports, downloads, search, scheduled processing, and record links after switching organizations. Review the [tenant tests](../../tests/integration/tenancy.test.ts), [cash report source filter](../../apps/starter/src/lib/cash-report.ts) and [site tests](../../tests/integration/retail-scope.test.ts). Run acceptance with the intended runtime database role, not only a migration-capable test account.

**If adding database-level tenant policies:** pilot one document family and separate migration, runtime and background-job responsibilities. Verify how transaction-scoped organization context behaves with a pooled connection, an absent context and an organization switch. Extend only after reports, scheduled jobs and public document links work correctly.

## 6. Decide what a confirmed sales order promises

Open Mercato has [confirmation](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/core/src/modules/wms_sales/subscribers/sales-order-confirmed-reserve.ts) and [cancellation](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/core/src/modules/wms_sales/subscribers/sales-order-cancelled-release.ts) subscribers for stock holds. Its [lifecycle tests](https://github.com/open-mercato/open-mercato/blob/dc2bb756a53c3fea21e2a33665967c97707a0b45/packages/core/src/modules/wms_sales/lib/__tests__/salesOrderHoldLifecycle.integration.test.ts#L320) cover concurrent attempts, repeated deliveries and cancellation.

Our [confirmation](../../packages/orders/src/service.ts#L330) records the order commitment; [fulfillment](../../packages/orders/src/service.ts#L371) checks and issues the goods. Confirmation does not create a stock hold. If there is one bag and a customer orders it for Friday, today’s cashier can still sell it. Refusing a later shipment prevents negative stock, but it does not protect the earlier promise.

**Decision:** keep the current behavior for a walk-in shop. Before promising reserved pickup or distribution orders, either tell staff that confirmation does not reserve stock or implement optional location-level holds. Check availability in every relevant stock-consuming path, release on cancellation, reconcile edits and consume the hold once on fulfillment. A POS-only installation should not depend on this feature.

## Recommended order of work

| When                               | Work                                                                             | Evidence to collect                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Before an approval-dependent pilot | Correct old-event recovery and expose stalled deliveries                         | Age-boundary regression plus one recovered approval with a single downstream posting           |
| Before handling real money         | Reconcile source records and signed movements by currency and day                | Receipt, return, partial payment, reversal and payroll examples reviewed by the business owner |
| Before a multi-business rollout    | Test role changes and organization/site isolation with the intended runtime role | Allowed and denied cases across pages, actions, background jobs and exports                    |
| Next engineering iteration         | Check actual package imports and declare optional integration ownership          | Clean dependency review and passing standalone retail profiles                                 |
| Only when the business requires it | Stock reservations or a formal accounting module                                 | Agreed order promise or accounting requirements, plus independent module tests                 |

This study complements the [release and recovery checklist](../manual/index.html#launch). It does not replace staging sign-off, a restore drill, hardware checks or a review of real business policies.

## Verification record

The final isolated run passed **146 existing tests across 16 suites**, plus **one temporary characterization test** for the retry behavior. The latter passed because it asserted the observed discrepancy, not because recovery works. No existing test was weakened. The test database and temporary container were isolated from the normal application. The external code and tests were read only.

Selected suites in [integration tests](../../tests/integration/): `core`, `foundations`, `connections`, `installer`, `module-access`, `tenancy`, `roles`, `custom-roles`, `retail`, `retail-day`, `retail-scope`, `orders`, `order-to-cash`, `procure-to-pay`, `finance-overview` and `payroll-runs`. The custom check used the same dispatcher and database schema as the existing suites. It is described above for conversion into a permanent regression test when the behavior is corrected.

The external hyperlinks pin the reviewed revisions. Local references describe the working tree on the study date. No third-party implementation was copied into the application.
