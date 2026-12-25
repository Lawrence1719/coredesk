# CoreDesk

[![CI](https://github.com/Lawrence1719/coredesk/actions/workflows/ci.yml/badge.svg)](https://github.com/Lawrence1719/coredesk/actions/workflows/ci.yml)

Reusable modules for building business systems — auth, roles, dashboards, CRM, inventory and more — on a typed, secure, portable stack.

**[CoreDesk Manual](docs/manual/index.html)** · [Documentation index](docs/README.md) · [First retail sale](docs/manual/index.html#shop) · [Free personal demo](docs/STAGING.md) · [Deployment and recovery](docs/manual/index.html#launch)

Open the manual locally in a browser for offline search, screenshots and printable chapters. On GitHub, use the documentation index for browsing and single-file export instructions.

## Choose your modules

In the starter, create an organization or open **Settings → Modules**. Choose a preset or pick individual modules, review what changes, then apply. The **Retail shop** preset keeps Inventory and Point of sale without activating the rest of the suite. Roles and site access still apply.

Owners can now select **Continue to setup** or open **Settings → Business setup**. The guide picks up at the first unfinished step. In a shop, set defaults, add a location and product, link a register, then review team access. Receiving stock is a separate action. For other modules, open the linked settings and confirm your review. [Guide and verification](docs/design/VERIFICATION.md#phase-2f--guided-business-setup).

Open **Desk → Dashboard** for current approvals, tasks, stock alerts and work shortcuts. Pick a metric to chart it over 7, 30 or 90 days. The CSV uses the same authorized metrics and retail site filters, including metrics under **Show all**. [Owner and cashier examples](docs/design/VERIFICATION.md#phase-2g--role-aware-desk).

Open the overview in **Inventory, POS, HR, Sales, Purchasing or Finance**. Choose **Customize** to reorder or hide sections and save a default trend period. Changes follow your membership across devices, separately for each workspace. Choose **Restore defaults → Save layout** to reset. Existing starter installations need [migration 0041](packages/db/drizzle/0041_workspace_preferences.sql) before opening these routes. Only enabled modules and authorized records appear. [Retail previews](docs/design/VERIFICATION.md#phase-2h--personal-workspace-overviews) · [Business previews](docs/design/VERIFICATION.md#phase-2i--business-workspace-overviews).

Choose **+ New** in Desk (just **+** on phones) to add a customer, product, invoice draft, expense or personal task without leaving the current page. Only actions you can use are shown. Choose **Done** to stay where you are, or **View** to open the record. [Desktop and mobile examples](docs/design/VERIFICATION.md#phase-2n--quick-create).

Use **Search** at the top of Desk or press **⌘K / Ctrl+K**. Type at least two characters for live records, including names, SKUs, barcodes and document numbers. Filter by category, use ↑/↓ and Enter to open a match, or choose **Pages** for navigation and actions only. Selecting a file downloads it. [Examples and access checks](docs/design/VERIFICATION.md#phase-2m--global-search).

Open **Desk → My Work** for your assigned tasks, current approvals, leave decisions and approved retail transactions awaiting completion. Use the filters or search to find an item, then open it to act in its original screen. Dates follow the business time zone. [Examples and checks](docs/design/VERIFICATION.md#phase-2k--my-work).

Open **Desk → Notifications** or the bell for overdue tasks, approvals and important unread alerts. Snooze a category until tomorrow or for seven days, or turn it off. Restore it under **Settings → Notification settings**. Reminders are in-app and specific to your membership; delivery channels are account-wide. [Examples and checks](docs/design/VERIFICATION.md#phase-2l--notification-center).

Open **Desk → Workflow map** to follow a process by role. Choose **My access** to highlight steps your permissions cover, or select a role to understand a handoff. The map is a guide, not a list of assigned work. Check **Inbox** for assigned reviews and **HR → Leave requests** for leave decisions. [Examples and coverage](docs/design/VERIFICATION.md#phase-2j--workflow-map).

For a separate server project, run `pnpm modules:create shop ../my-shop` from this repository. Use `pos` or `inventory` instead of `shop` for a single service. This creates a new source workspace, not a new website or an upgrade. See the [installation guide](packages/core/README.md#generate-a-retail-service-workspace).

## Stack

Next.js · TypeScript · Postgres · Drizzle ORM · Better Auth · Tailwind + shadcn/ui · Turborepo + pnpm

See the [Developer Guide](docs/DEVELOPER.md) for versions, request flow, database rules and module development. For dependency changes, follow the [upgrade policy and version history](docs/UPGRADES.md). Direct versions live in the [pnpm catalog](pnpm-workspace.yaml); run `pnpm check:stack` to catch drift. The [CI workflow](.github/workflows/ci.yml) lets you try a different Node or PostgreSQL major on a disposable runner without changing local development.

## Structure

```
apps/starter      demo app with the modules installed
tests             integration tests (real Postgres, real auth handler)
packages/config   shared TypeScript config
packages/core     Module selection, presets and shared calculations
packages/catalog  Stock-free goods and services, pricing and validation
packages/db       Drizzle client, schema and migrations
packages/auth     Auth, roles & teams module
packages/shell    App shell module (sidebar, top bar, theme, ⌘K)
packages/ui       Shared components, design tokens, dialogs, toasts, dropdown, date picker
packages/audit    Audit log module (append-only, searchable, CSV export)
packages/reports  Dashboard & reports module (KPI tiles, trends, breakdowns)
packages/notifications  In-app + email notifications with preferences
packages/files    Uploads with type checking, S3 or local storage
packages/forms    Form builder, public share links, responses
packages/crm      Customers, contacts, deals pipeline, timeline
packages/tasks    Tasks, projects board, checklists, repeating work
packages/invoicing  Quotes, invoices, payments, customer links
packages/inventory  Products, locations, stock ledger, reorder alerts
packages/orders   Sales orders: confirm, fulfill from stock, invoice
packages/bookings  Services, hours, slots, public booking page
packages/pos       Till, receipts, refunds, cash drawer, shift reports
packages/hr        Employee records, time clock, timesheets, leave, payroll approvals and payments
packages/memberships  Plans, renewals, check-in desk, member cards
packages/ledger    One money ledger every module posts to, in and out
packages/features  Per-business switches: modules, approvals, automation
packages/events    Business events: outbox, subscribers, retries
packages/approvals  Approval rules, steps and inbox for any document
packages/expenses  Money spent, through approvals, posted as money out
packages/purchasing  Suppliers, requests, quotes, purchase orders, receiving, returns
packages/payables  Supplier bills, matching, payments, credits, aging
packages/production  Recipes, work orders, material planning, costing
packages/jobs     Custom jobs: stages, job costing, sign-off, billing
```

## Quickstart

### OrbStack on macOS

Start OrbStack and run these commands from the repository root with Node 24 and pnpm 11.10.0:

```bash
pnpm install --frozen-lockfile
pnpm dev:orb
```

For subsequent starts, just run `pnpm dev:orb`. The [local launcher](./scripts/dev-orb.mjs) creates a private `.env` with a generated auth secret only if missing. It checks the local database and auth origin, waits for PostgreSQL in the OrbStack Docker context, applies pending migrations and starts the app. It never seeds or resets the database. Existing environment files are preserved; check shell overrides if the launcher rejects the target.

New environment files select PostgreSQL 19. Existing files without `POSTGRES_MAJOR` keep PostgreSQL 17 and the original volume. Changing the major selects a **different volume**; it does not migrate data. See [database upgrades](docs/UPGRADES.md#local-postgresql-versions).

Open [Sign in](http://localhost:3000/sign-in) or [Sign up](http://localhost:3000/sign-up). New owners create an organization, choose modules, then follow **Settings → Business setup**. PostgreSQL listens on `127.0.0.1:5432`; the database and role are both `templates`. Data persists in the Compose volume. Stop the app with Ctrl+C. To also stop PostgreSQL without deleting data, run `docker --context orbstack compose stop postgres`.

### Other Docker contexts or a separate development database

```bash
test -f .env || cp .env.example .env   # set BETTER_AUTH_SECRET; check the local database and origin
docker compose up -d --wait postgres    # omit for a separate development database
pnpm install --frozen-lockfile
pnpm --filter @templates/db db:migrate
pnpm dev
# Optional: after local sign-up, run in a second terminal using that account’s email.
# pnpm --filter @templates/starter seed:demo -- you@example.test
```

## Tests

Use a [disposable local test database](docs/manual/index.html#testing) only. The suite drops and recreates its target (default: `templates_test`). Check `TEST_DATABASE_URL` first.

```bash
docker compose up -d
pnpm test
```

Integration tests run against a throwaway Postgres database and the real auth handler — no mocked database. They cover sign-in and rate limiting, cross-site request protection, tenant isolation, every role's permissions, the audit log (correct actor, tamper resistance, org scoping, CSV safety), dashboard metrics (day bucketing, period comparison, org scoping), notifications (right recipients, preferences, inbox isolation, email escaping), files (type detection, name sanitizing, org isolation, delete rights), forms (validation, spam protection, members-only access, org isolation), the CRM (search, pipeline moves, money parsing, owner checks, database-level tenant links), tasks (repeat rules, due buckets, delete rights, comment notifications), invoicing (exact money math, gap-free numbering under concurrency, no overpayment, database-locked sent invoices), inventory (no overselling under concurrency, deadlock-free transfers, append-only stock ledger), orders (all-or-nothing fulfillment from stock, locked finished orders, append-only history), bookings (no double booking under concurrency, daylight-saving-safe slots, bot and rate limits), the point of sale (no double charges on retries, no overselling, refunds never exceed the sale, drawer math, locked sales and closed shifts), staff & HR (private fields hidden, no overlapping time or leave, balances that can't be overdrawn under concurrency, no self-approval), memberships (visit limits and double scans under concurrency, one renewal per period, replaced cards stop working, scheduled jobs that are safe to repeat), and the foundations (events only when their change commits, one run per subscriber under racing dispatchers, retries with backoff, multi-step approvals with one decision per step and no self-approval, features that survive bad data), and purchasing (approval and quote rules, one order per request line, racing deliveries that can't over-receive, one receipt per key, quality checks, returns that can't exceed what arrived), and payables (two- and three-way matching, holds, duplicate invoice numbers refused, racing payments that can't overpay, ledger corrections, one credit per return), and production (recipe loops refused, cost rollup by costing level, backflush and manual materials, racing output that can't over-produce, all-or-nothing material use, planning that counts stock, orders and work in progress), and jobs (stages in order, sign-off, fixed and cost-plus billing less deposits, one job per quote, finished jobs locked). CI runs lint, typecheck, tests and build on every push.

## Modules

All seven core modules are done; business modules are shipping now. Everything is MIT-licensed. Each module has its own README with features, setup and security notes.

### Core

| Module                                  | What it gives you                                                            | Status  |
| --------------------------------------- | ---------------------------------------------------------------------------- | ------- |
| [Auth, roles & teams](packages/auth)    | Sign-in, organizations, invitations, owner/admin/member roles, server guards | ✅ v0.1 |
| [App shell](packages/shell)             | Sidebar, top bar, org switcher, theme, ⌘K command palette                    | ✅ v0.1 |
| [Audit log](packages/audit)             | Append-only history, search, filters, CSV export                             | ✅ v0.1 |
| [Dashboard & reports](packages/reports) | KPI tiles, trend charts, breakdowns, date ranges                             | ✅ v0.1 |
| [Notifications](packages/notifications) | In-app bell, inbox, email, per-user preferences                              | ✅ v0.1 |
| [Files](packages/files)                 | Uploads with type checking, S3 or local storage                              | ✅ v0.1 |
| [Forms](packages/forms)                 | Form builder, public share links, responses                                  | ✅ v0.1 |

### Business

| Module                                     | What it gives you                                                                                             | Status  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------- |
| [CRM](packages/crm)                        | Customers, contacts, deals pipeline, activity timeline, CSV export                                            | ✅ v0.1 |
| [Tasks & projects](packages/tasks)         | Assignments, checklists, due dates, repeating work, project boards                                            | ✅ v0.1 |
| [Invoicing & payments](packages/invoicing) | Quotes, invoices, payments, customer links, reminders                                                         | ✅ v0.1 |
| [Inventory](packages/inventory)            | Products, locations, stock ledger, transfers, counts, low-stock alerts                                        | ✅ v0.1 |
| [Orders & sales](packages/orders)          | Order workflow: confirm, fulfill from stock, invoice, full history                                            | ✅ v0.1 |
| [Purchasing](packages/purchasing)          | Suppliers, price lists, requests, approvals, quotes, purchase orders, receiving with QC, returns              | ✅ v0.1 |
| [Bills to pay](packages/payables)          | Supplier bills with two- or three-way matching, holds, approval, payments, credits, aging                     | ✅ v0.1 |
| [Production](packages/production)          | Recipes with versions and cost rollup, work orders, backflush or manual materials, costing, planning          | ✅ v0.1 |
| [Jobs](packages/jobs)                      | Custom jobs from quotes: stages, time and materials, sign-off, estimate vs actual, deposit and final invoices | ✅ v0.1 |
| [Scheduling & bookings](packages/bookings) | Services, hours, time off, slots, public booking page, no double booking                                      | ✅ v0.1 |
| [Point of sale](packages/pos)              | Till, barcode scan, split payments, receipts, refunds, cash drawer, shifts                                    | ✅ v0.1 |
| [Staff & HR](packages/hr)                  | Employee records, time clock, timesheets, leave approvals, payroll approvals and payments                     | ✅ v0.1 |
| [Memberships](packages/memberships)        | Plans, renewals, pause, check-in desk, member cards, reminders                                                | ✅ v0.1 |

### Foundations

Shared pieces the business modules build on. Every business chooses how it works.

| Module                                 | What it gives you                                                                        | Status   |
| -------------------------------------- | ---------------------------------------------------------------------------------------- | -------- |
| [Shared catalog](packages/catalog)     | Product validation, pricing, untracked goods and services                                | Internal |
| [Shared core](packages/core)           | Money, quantities, calendar dates, module requirements, navigation and integration rules | Internal |
| [Business features](packages/features) | Per-business switches: modules on/off, approvals, automation, currency and time zone     | ✅ v0.1  |
| [Business events](packages/events)     | Modules announce what happened; others react. Outbox, retries, an event log              | ✅ v0.1  |
| [Approvals](packages/approvals)        | One engine for every sign-off: none, one step, or levels by amount, department, category | ✅ v0.1  |
| [Money ledger](packages/ledger)        | Money in and out from every module, append-only; net cash flow on the dashboard          | ✅ v0.1  |
| [Expenses](packages/expenses)          | Money spent outside purchasing, through approvals, posted as money out                   | ✅ v0.1  |

## How the modules connect

The business modules share one database and work as one system. Direct links
are made in the same transaction as the record they come from; looser ones go
through [business events](packages/events), so a module can react to another
without depending on it. Covered by `tests/integration/connections.test.ts` and
`tests/integration/foundations.test.ts`.

| When this happens                                         | This follows                                                                                | Modules                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------- |
| A sale or refund at the till                              | Money in (or out) on the ledger, against the customer                                       | POS → Ledger                |
| An invoice payment is recorded or removed                 | Money in, or a correcting entry                                                             | Invoicing → Ledger          |
| A booking is marked completed                             | Freeze the price. Collect direct charges in parts or in full; companies get a draft invoice | Bookings → Ledger/Invoicing |
| A club period is paid now or later                        | Money in. Invoiced periods post when the invoice is paid                                    | Memberships → Ledger        |
| A club member buys at the till                            | Their plan's till discount applies automatically                                            | Memberships → POS           |
| Someone uses the till (optional setting)                  | They must be clocked in                                                                     | Staff & HR → POS            |
| Leave is approved                                         | That person's bookable slots disappear; leave over their bookings is refused                | Staff & HR ↔ Bookings       |
| A deal is won                                             | A draft order is created for the customer, once (an event; can be switched off)             | CRM → Orders                |
| Stock falls to its reorder point                          | A reorder task for whoever handles reorders; stock back above closes it                     | Inventory → Tasks           |
| An invoice goes overdue (daily job)                       | A chase task for whoever handles collections; paying in full closes it                      | Invoicing → Tasks           |
| Something needs a sign-off                                | The approvers for the matching rule are notified; the requester hears the outcome           | Approvals → Notifications   |
| An expense is approved                                    | Money out on the ledger, included in net cash flow                                          | Expenses → Ledger           |
| A product falls to its reorder point (bought)             | It joins an automatic draft purchase request, unless already requested or on order          | Inventory → Purchasing      |
| A purchase request or order is approved                   | The request can be ordered; the order can be sent                                           | Approvals → Purchasing      |
| Goods are received                                        | Accepted goods go into stock at the order's cost; the product's cost follows                | Purchasing → Inventory      |
| Goods are returned from stock                             | They leave inventory                                                                        | Purchasing → Inventory      |
| A supplier bill is entered against an order               | It's checked against the order and what arrived; differences hold or refuse it              | Payables ↔ Purchasing       |
| A supplier is paid                                        | Money out on the ledger; included in net cash flow                                          | Payables → Ledger           |
| A return is credited                                      | The credit reduces what's owed on that supplier's bills                                     | Purchasing → Payables       |
| A product made ahead falls to its reorder point           | A draft work order for the suggested quantity, unless one is open                           | Inventory → Production      |
| A customer order with made-to-order products is confirmed | A draft work order per line, once                                                           | Orders → Production         |
| Work orders are short of bought materials                 | One click (or release) sends Purchasing a request                                           | Production → Purchasing     |
| Output is reported                                        | Materials leave stock, the product goes in at its real cost                                 | Production → Inventory      |
| A quote is accepted                                       | It can become a job at the quoted price, once                                               | Invoicing → Jobs            |
| A job starts with a deposit / is completed                | A deposit invoice, then the final invoice less the deposit                                  | Jobs → Invoicing            |
| Materials are used on a job                               | They leave stock at their cost, counted against the job's estimate                          | Jobs → Inventory            |

The dashboard shows net cash flow from permitted, enabled sources for eligible users without site restrictions. Each customer's page shows
what they've done across the business: money paid, membership, bookings, till
purchases and orders.

**Scheduled work:** [Vercel Cron](apps/starter/vercel.json) calls the production
deployment once a day (00:00 UTC hour). Set a unique server-only `CRON_SECRET`
of at least 16 characters before deploying. On other hosts schedule one
`GET /api/cron/daily` with
`Authorization: Bearer $CRON_SECRET` to run membership renewals and reminders,
raise chase tasks for overdue invoices, and retry any event subscribers that
failed. Do not also schedule the membership-only endpoint.

## License

MIT
