# CoreDesk Manual

**Inside CoreDesk:** Choose **Help** beside the bell for the current guide, all chapters or troubleshooting. [How it works](manual/index.html#desk--get-help-without-leaving-your-work). The [signed-in route](../apps/starter/src/app/manual/route.ts) serves this same HTML source and its referenced screenshots. Update the [page-to-chapter links](../apps/starter/src/config/manual.ts) when adding new workspaces.

**[Open the searchable manual](manual/index.html)** in a browser. The manual works offline: no application, login, database or web server is required. In a repository viewer that shows HTML as source, open the local file from your checkout or use the single-file edition below.

This manual covers the modular business system in [the starter](../apps/starter/). The screenshots use demo businesses. A different role, branch, module selection or record status can change what appears.

## Choose a reading path

**Desk and shop floor:** [Camera scanning, member cards and printable QR labels](manual/index.html#scanning)

**Sales and Buying:** [Find contacts, share a record and review duplicates](manual/index.html#contacts) · [Customers and deals](manual/index.html#crm) · [Purchasing](manual/index.html#purchasing)

**Business owners:** [Check system health, pause and resume operations](manual/index.html#maintenance) · [Release checks](STAGING.md#system--maintenance)

**Integrations:** [Connect apps and review deliveries](manual/index.html#integrations) · [Set up and ask CoreDesk AI](manual/index.html#coredesk-ai) · [API and provider setup](INTEGRATIONS.md)

**Developers:** [Personal demo hosting](STAGING.md) · [Developer Guide](DEVELOPER.md) · [Upgrade policy and version history](UPGRADES.md) · [Offline stack overview](manual/index.html#developer) · [Upgrade and rollback checklist](manual/index.html#upgrades)

| Audience                 | Start here                                              | Next                                                                                                                               |
| ------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| New business owner       | [Create or join a business](manual/index.html#account)  | [Choose modules](manual/index.html#modules) → [first retail sale](manual/index.html#shop)                                          |
| Staff                    | [Find your work](manual/index.html#desk)                | [Working with records](manual/index.html#records) → [tasks and projects](manual/index.html#tasks)                                  |
| Administrator            | [Roles](manual/index.html#roles)                        | [Site access](manual/index.html#sites) → [approval rules](manual/index.html#approvals) → [custom fields](manual/index.html#fields) |
| Finance or HR lead       | [Balances and cash flow](manual/index.html#finance)     | [Payroll](manual/index.html#payroll) → [end-of-day review](manual/index.html#close)                                                |
| Developer                | [Installation](manual/index.html#install)               | [Architecture](manual/index.html#architecture) → [shared UI](manual/index.html#components) → [tests](manual/index.html#testing)    |
| Release or support owner | [Environment and jobs](manual/index.html#configuration) | [Deployment and recovery](manual/index.html#launch) → [troubleshooting](manual/index.html#support)                                 |

Press **/**, **Ctrl+K** or **⌘K** to search. Use the arrow keys and Enter to open a result. Escape closes search, an image or the mobile chapter list. Choose **Print page** to print the current topic or save it as a PDF through the browser. Printing a transaction is [a separate action](manual/index.html#print).

## Module directory

The [module catalog](../packages/core/src/modules.ts) defines the host keys. The [starter navigation](../apps/starter/src/config/nav.ts) determines where pages appear. These keys are not roles. A feature’s package dependencies, installed features and a person’s permissions are three different things.

| Host key      | Workspace and user guide                                                                                                          | Implementation notes                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `inventory`   | [Inventory: products, movements and reordering](manual/index.html#inventory) · [counts](manual/index.html#refunds)                | [Inventory](../packages/inventory/README.md)                                       |
| `pos`         | [POS: catalog](manual/index.html#catalog) · [registers and shifts](manual/index.html#till) · [refunds](manual/index.html#refunds) | [POS](../packages/pos/README.md) · [shared catalog](../packages/catalog/README.md) |
| `crm`         | [Sales: customers and deals](manual/index.html#crm)                                                                               | [CRM](../packages/crm/README.md)                                                   |
| `orders`      | [Sales: orders and fulfillment](manual/index.html#orders)                                                                         | [Orders](../packages/orders/README.md)                                             |
| `purchasing`  | [Buying: suppliers, requests, orders and receiving](manual/index.html#purchasing)                                                 | [Purchasing](../packages/purchasing/README.md)                                     |
| `payables`    | [Finance: supplier bills, payments and credits](manual/index.html#bills)                                                          | [Payables](../packages/payables/README.md)                                         |
| `invoicing`   | [Finance: quotes, invoices and payments](manual/index.html#invoices)                                                              | [Invoicing](../packages/invoicing/README.md)                                       |
| `expenses`    | [Finance: expenses](manual/index.html#expenses)                                                                                   | [Expenses](../packages/expenses/README.md)                                         |
| `hr`          | [HR: staff and time](manual/index.html#time) · [leave](manual/index.html#leave) · [payroll](manual/index.html#payroll)            | [Staff & HR](../packages/hr/README.md)                                             |
| `bookings`    | [Services: appointments](manual/index.html#bookings)                                                                              | [Bookings](../packages/bookings/README.md)                                         |
| `memberships` | [Services: plans, renewals and visits](manual/index.html#memberships)                                                             | [Memberships](../packages/memberships/README.md)                                   |
| `jobs`        | [Services: customer jobs and billing](manual/index.html#jobs)                                                                     | [Jobs](../packages/jobs/README.md)                                                 |
| `production`  | [Production: recipes, work orders and planning](manual/index.html#production)                                                     | [Production](../packages/production/README.md)                                     |
| `tasks`       | [Work: assignments and repeating tasks](manual/index.html#tasks)                                                                  | [Tasks](../packages/tasks/README.md)                                               |
| `projects`    | [Work: project boards](manual/index.html#tasks)                                                                                   | [Projects share the Tasks package](../packages/tasks/README.md)                    |
| `files`       | [Work: shared files](manual/index.html#files)                                                                                     | [Files](../packages/files/README.md)                                               |
| `forms`       | [Work: forms and responses](manual/index.html#files)                                                                              | [Forms](../packages/forms/README.md)                                               |

## Business workflow guides

**Automatic references · 26 December 2026:** [Workflow and examples](design/2026-12-26-automatic-references.md) · [All 17 modules](design/specs/2026-12-26-automatic-numbering-design.md). New records get readable codes without changing existing document numbers.

[Sales dispatch](design/2026-12-26-sales-dispatch.md) follows an order from confirmation to shipment when the workshop has reserved some units. The [integration audit](design/2026-12-25-integration-audit.md) distinguishes automatic updates from staff actions. When changing a workflow, update the relevant walkthrough, operator manual, in-app Workflow map and verification evidence in the same change.

## Production planning documents

For current features, see the [Production manual](manual/index.html#production). For the implemented presets, job cards, materials, WIP, quality control, machine scheduling, maintenance, [performance and cost review](design/2026-12-25-production-workflows.md#current-workflow--cost-and-time-review) and later factory proposals, read the [business walkthrough](design/2026-12-25-production-workflows.md) and [architecture and acceptance criteria](design/specs/2026-12-25-production-expansion-design.md). Basic remains the default. Scheduling and final inspection are opt-in. Attendance comparison is read-only. The [local pilot](design/VERIFICATION.md#production-pilot-and-recovery) covers [pausing and resuming work](design/2026-12-25-production-workflows.md#current-workflow--pause-and-recover-production), not live enrollment.

## Engineering reference

[Cross-module integration audit](design/2026-12-25-integration-audit.md) — automatic changes, approval boundaries, regression tests and remaining gaps.

[Pre-deployment study: Open Mercato and OpenBooks](design/2026-12-24-erp-comparison.md) compares module boundaries, approval recovery, financial controls and stock reservations with the starter.

- **Host and installation:** [Core and presets](../packages/core/README.md), [organization features](../packages/features/README.md), [standalone service setup](../scripts/standalone/README.md), [environment template](../.env.example). To run a full Desk for only Inventory + POS, choose the shop preset, not the service generator.
- **Access:** [Authentication and role catalog](../packages/auth/README.md), [site presets](../apps/starter/src/lib/retail-rights.ts), [approval service](../packages/approvals/README.md), [security notes](../SECURITY.md). Check the current [workflow definitions](../apps/starter/src/config/workflows.ts) before changing a handover.
- **Interface:** [Shell](../packages/shell/README.md), [component examples and API](../packages/ui/README.md), [UI kit](../apps/starter/src/components/ui-kit.tsx), [spreadsheet guide](manual/index.html#sheets), [printing](manual/index.html#print).
- **Data and automation:** [Schema](../packages/db/src/schema/), [migrations](../packages/db/drizzle/), [audit log](../packages/audit/README.md), [events and retries](../packages/events/README.md), [notifications](../packages/notifications/README.md), [scheduler entry point](../apps/starter/src/app/api/cron/daily/route.ts).
- **Reporting:** [POS costs and gross profit](design/specs/2026-12-25-pos-accounting-design.md), [Dashboard](../packages/reports/README.md), [money ledger](../packages/ledger/README.md), [cash report access policy](../apps/starter/src/lib/cash-report.ts). The cash report is not accrual accounting.
- **Quality:** [Integration setup](../tests/README.md), [database checks](../tests/sql/), [CI workflow](../.github/workflows/ci.yml), [past verification evidence](design/VERIFICATION.md). Review the evidence for its date and scope. It is not a current production sign-off.
- **Design history:** [Overview](design/OVERVIEW.md), [specifications](design/specs/), [implementation plans](design/plans/), [demo screenshots](design/desk/). Design proposals are not promises of shipped behavior.

## Produce a single offline copy

Run from the repository root with Node 24:

```sh
node docs/manual/pack.mjs
```

The [packaging script](manual/pack.mjs) checks local anchors and image paths, then creates `docs/manual/dist/Desk-Manual.html` with its styles, search and screenshots embedded. The output directory is ignored by Git. Send only the generated file when distributing an offline edition. The source edition needs the [manual](manual/) and its referenced [screenshots](design/desk/) in their existing relative locations.

## Keep the manual current

1. Edit [the articles](manual/index.html). Give a new article a stable unique ID, a group matching its adjacent articles, a short navigation label and search keywords. Start with one H1 and an introductory paragraph, then use H2s for tasks. Link to other chapters by ID. The [reader](manual/manual.js) generates chapter navigation, section anchors and search results from this content.
2. Describe the required access, starting state, action, expected record or posting and recovery path. Distinguish **requested**, **approved**, **executed** and **paid**. Do not infer access from the menu or use live names, tokens or payroll data in examples.
3. Use sanitized PNG screenshots with their original dimensions, descriptive alternative text and a caption. Update the corresponding package guide and module directory for changes to permissions or workflows. Use [the shared stylesheet](manual/manual.css) rather than per-article styling.
4. Run `pnpm exec biome check docs/manual` and regenerate the offline copy. Open both editions, check direct links, search, keyboard, mobile layout, screenshots and print preview. Verify instructions against the relevant role and enabled modules before release.
