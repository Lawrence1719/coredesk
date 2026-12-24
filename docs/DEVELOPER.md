# CoreDesk developer guide

[Manual](manual/index.html#developer) · [Setup](../README.md#quickstart) · [Upgrades and version history](UPGRADES.md) · [Test evidence](design/VERIFICATION.md)

CoreDesk is one Next.js application with reusable server packages. A shop can run Inventory and POS without activating HR or purchasing. A generated retail project is different: it contains services and a schema, **not** the Desk UI or an authentication boundary.

## Start a local business

Use Node 24, pnpm 11.10.0 and OrbStack on macOS. From the repository root:

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm check:stack
pnpm dev:orb
```

The [launcher](../scripts/dev-orb.mjs) creates a private environment file only on first use, starts PostgreSQL 17 on loopback, applies pending migrations and starts the app. It reuses persistent data. Back up an existing database before starting a branch that introduces migrations. Open [Desk](http://localhost:3000), sign up, create an organization, choose **Shop** and continue to Business setup. Use a test business for experiments. See [installation](manual/index.html#install) for other environments.

## What runs where

The versions below are the **24 December 2026 baseline**, not a claim about upstream releases. For current exact direct pins read the [catalog](../pnpm-workspace.yaml); for transitive resolutions read the [lockfile](../pnpm-lock.yaml).

| Layer                 | Baseline                                                                                | Responsibility / first place to look                                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime and workspace | Node 24 (local 24.22.0), pnpm 11.10.0, Turbo 2.11.10                                    | [Workspace commands](../package.json), [task graph](../turbo.json). Use Node 24 to match CI, even though the engine floor is lower.                                                                                        |
| Application           | Next.js 16.4.6, React and React DOM 19.3.0, TypeScript 5.9.3                            | [Routes and server actions](../apps/starter/src/app/), [app configuration](../apps/starter/next.config.ts). Read the installed Next.js guides before changing framework code.                                              |
| Interface             | Tailwind CSS and PostCSS plugin 4.3.5, Radix primitives, Lucide React 1.71.0            | [Reusable UI](../packages/ui/src/), [shell](../packages/shell/src/) and [navigation](../apps/starter/src/config/nav.ts). Components are source in the repo, not a single upgradable shadcn runtime.                        |
| Identity and input    | Better Auth 1.7.19, Zod 4.6.7                                                           | [Guards](../packages/auth/src/guards.ts), [permission statements](../packages/auth/src/permissions.ts), [role editor catalog](../packages/auth/src/catalog.ts), module-specific definitions.                               |
| Persistence           | PostgreSQL 17 (local 17.11), Postgres.js 4.1.0, Drizzle ORM 0.45.4, Drizzle Kit 0.31.11 | [Client and transactions](../packages/db/src/index.ts), [schema](../packages/db/src/schema/), [SQL migrations](../packages/db/drizzle/).                                                                                   |
| Business workflows    | Workspace source                                                                        | [Approvals](../packages/approvals/src/), [events](../packages/events/README.md), [subscriber registration](../apps/starter/src/lib/events.ts), [cash ledger](../packages/ledger/src/) and [audit](../packages/audit/src/). |
| Quality               | Biome 2.6.6, Vitest 5.1.0                                                               | [CI](../.github/workflows/ci.yml), [integration tests](../tests/integration/), [SQL contracts](../tests/sql/) and [retail pilots](../tests/scripts/check-pilots.mjs).                                                      |

## Trace a real write: approved expense

1. The [expense action](../apps/starter/src/app/actions/expenses.ts) resolves the active organization and checks permission and module availability through [module access](../apps/starter/src/lib/module-access.ts). A submitted organization ID is a stale-tab check, never proof of membership.
2. The [expense service](../packages/expenses/src/index.ts) validates data, scopes department lookup to that organization, then records the expense and submits it for approval in one transaction. An immediate approval posts in that transaction. A pending request does **not** post.
3. After review the app routes `approval.decided` to `expenses.settle`. Settlement locks the expense and checks the request, actor, document, amount, currency and state. A repeated delivery must not post again. Review authority and execution authority can differ.
4. A USD 49.95 expense produces one money-out entry of −4,995 cents. Compare the [recovery test](../tests/integration/event-recovery.test.ts) with [payment reversal tests](../tests/integration/finance-overview.test.ts): a legitimate reversal may share a source reference. Do not enforce uniqueness on the reference alone.

### Data rules for new code

- Resolve membership server-side. Scope reads, joins, writes, exports and background jobs by organization and applicable site. Recheck at execution, including after approval. Do not treat an enabled module, a visible link or a client-provided ID as authorization.
- Keep money in integer minor units with the currency and quantities in the service’s declared scale. Use the business time zone for reporting days. Never sum across currencies. The cash ledger is not a double-entry general ledger.
- Put state changes and dependent movements in the same transaction. Use conditional updates, locks or appropriate unique constraints for concurrent writers. Emit events in the originating transaction. Handlers may run more than once; recheck current policy and make effects idempotent.
- Change the [schema exports](../packages/db/src/schema/index.ts), generate a migration with `pnpm --filter @templates/db db:generate` against development configuration, inspect the SQL and include required constraints or triggers. Preserve applied migrations. Test a clean install, an upgrade from a restored copy and a second startup. See [upgrade rules](UPGRADES.md#database-changes).

## Reuse the interface

| Need                                    | Use                                                                                                                                                                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choose a stored value vs. run a command | [Select](../packages/ui/src/select.tsx) for form values; [Dropdown](../packages/ui/src/dropdown.tsx) for actions.                                                                                                                       |
| Dates and forms                         | [Field with type date, DateTimeField, ActionForm and SubmitButton](../packages/ui/src/form.tsx). Keep calendar dates distinct from timestamps.                                                                                          |
| Consequential writes                    | [ConfirmButton or confirmForm](../packages/ui/src/confirm.tsx). Describe the effect, prevent repeated submission, handle errors and refresh. Confirmation does not replace business approval.                                           |
| Lists and feedback                      | [RecordTable](../apps/starter/src/components/record-table.tsx) for server-paged lists, [DataTable](../packages/ui/src/data-table.tsx) for the shared table, [states](../packages/ui/src/states.tsx) for loading, empty and error views. |

Check keyboard access, narrow screens, long labels and denied actions. Follow the [component guide](manual/index.html#components) before adding another control.

## Add a module: example service reminders

This is an extension example, not an installed module. Start with a reminder that works independently; make creating a follow-up task optional.

1. **Define the contract.** Decide which users can see, create and complete a reminder, what scope it belongs to, how duplicates are prevented and what happens when Tasks is off. Write failing tests for allowed, denied and repeated completion.
2. **Package and data.** Follow the [expenses package](../packages/expenses/) for typed definitions and a server service. Declare real workspace dependencies via `workspace:*`, external dependencies via `catalog:`. Do not import the starter from a shared package. Add scoped schema, migrations and database tests as needed.
3. **Activation.** Register the module, package requirements, page permission and optional connections in the [catalog](../packages/core/src/modules.ts). Check [defaults](../packages/features/src/definitions.ts), [effective settings](../packages/features/src/index.ts), [installer](../apps/starter/src/components/module-installer.tsx) and intended presets. A build dependency is not permission to activate another module. Update affected exhaustive maps and tests.
4. **Access and UI.** Register actions in the permission statements and role editor, then add guarded routes, actions and [navigation](../apps/starter/src/config/nav.ts). Review search, exports and [workflow links](../apps/starter/src/config/workflows.ts) for visibility. Never rely on a layout guard alone.
5. **Connections.** If reminders create tasks, keep the reminder usable without Tasks. Declare the event payload in [event definitions](../packages/events/src/definitions.ts); register a stable subscriber with a current policy check in the host. Keep one task per intended reminder occurrence. Do not automatically replay history when enabling an integration.
6. **Prove it.** Test two businesses, role removal, stale forms, module off, disabled optional connections and simultaneous replay. Run the [verification sequence](UPGRADES.md#verify-a-candidate), update the manual and record the evidence. The retail generator supports only Inventory, POS and Shop; extending it requires its own schema and pilot coverage.
