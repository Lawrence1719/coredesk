# templates

[![CI](https://github.com/Lawrence1719/templates/actions/workflows/ci.yml/badge.svg)](https://github.com/Lawrence1719/templates/actions/workflows/ci.yml)

Reusable modules for building business systems — auth, roles, dashboards, CRM, inventory and more — on a typed, secure, portable stack.

> Work in progress. Modules ship one at a time, each with its own docs.

## Stack

Next.js · TypeScript · Postgres · Drizzle ORM · Better Auth · Tailwind + shadcn/ui · Turborepo + pnpm

## Structure

```
apps/starter      demo app with the modules installed
tests             integration tests (real Postgres, real auth handler)
packages/config   shared TypeScript config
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
packages/hr        Employee records, time clock, timesheets, leave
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

```bash
cp .env.example .env   # then set BETTER_AUTH_SECRET
docker compose up -d
pnpm install
pnpm --filter @templates/db db:migrate
# optional: 90 days of demo data for a user you signed up with
pnpm --filter @templates/starter seed:demo -- you@example.com
pnpm dev
```

## Tests

```bash
docker compose up -d
pnpm test
```

381 integration tests run against a throwaway Postgres database and the real auth handler — no mocked database. They cover sign-in and rate limiting, cross-site request protection, tenant isolation, every role's permissions, the audit log (correct actor, tamper resistance, org scoping, CSV safety), dashboard metrics (day bucketing, period comparison, org scoping), notifications (right recipients, preferences, inbox isolation, email escaping), files (type detection, name sanitizing, org isolation, delete rights), forms (validation, spam protection, members-only access, org isolation), the CRM (search, pipeline moves, money parsing, owner checks, database-level tenant links), tasks (repeat rules, due buckets, delete rights, comment notifications), invoicing (exact money math, gap-free numbering under concurrency, no overpayment, database-locked sent invoices), inventory (no overselling under concurrency, deadlock-free transfers, append-only stock ledger), orders (all-or-nothing fulfillment from stock, locked finished orders, append-only history), bookings (no double booking under concurrency, daylight-saving-safe slots, bot and rate limits), the point of sale (no double charges on retries, no overselling, refunds never exceed the sale, drawer math, locked sales and closed shifts), staff & HR (private fields hidden, no overlapping time or leave, balances that can't be overdrawn under concurrency, no self-approval), memberships (visit limits and double scans under concurrency, one renewal per period, replaced cards stop working, scheduled jobs that are safe to repeat), and the foundations (events only when their change commits, one run per subscriber under racing dispatchers, retries with backoff, multi-step approvals with one decision per step and no self-approval, features that survive bad data), and purchasing (approval and quote rules, one order per request line, racing deliveries that can't over-receive, one receipt per key, quality checks, returns that can't exceed what arrived), and payables (two- and three-way matching, holds, duplicate invoice numbers refused, racing payments that can't overpay, ledger corrections, one credit per return), and production (recipe loops refused, cost rollup by costing level, backflush and manual materials, racing output that can't over-produce, all-or-nothing material use, planning that counts stock, orders and work in progress), and jobs (stages in order, sign-off, fixed and cost-plus billing less deposits, one job per quote, finished jobs locked). CI runs lint, typecheck, tests and build on every push.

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
| [Staff & HR](packages/hr)                  | Employee records, time clock, timesheets, leave with approvals                                                | ✅ v0.1 |
| [Memberships](packages/memberships)        | Plans, renewals, pause, check-in desk, member cards, reminders                                                | ✅ v0.1 |

### Foundations

Shared pieces the business modules build on. Every business chooses how it works.

| Module                                 | What it gives you                                                                        | Status  |
| -------------------------------------- | ---------------------------------------------------------------------------------------- | ------- |
| [Business features](packages/features) | Per-business switches: modules on/off, approvals, automation, currency and time zone     | ✅ v0.1 |
| [Business events](packages/events)     | Modules announce what happened; others react. Outbox, retries, an event log              | ✅ v0.1 |
| [Approvals](packages/approvals)        | One engine for every sign-off: none, one step, or levels by amount, department, category | ✅ v0.1 |
| [Money ledger](packages/ledger)        | Money in and out from every module, append-only; profit on the dashboard                 | ✅ v0.1 |
| [Expenses](packages/expenses)          | Money spent outside purchasing, through approvals, posted as money out                   | ✅ v0.1 |

## How the modules connect

The business modules share one database and work as one system. Direct links
are made in the same transaction as the record they come from; looser ones go
through [business events](packages/events), so a module can react to another
without depending on it. Covered by `tests/integration/connections.test.ts` and
`tests/integration/foundations.test.ts`.

| When this happens                                         | This follows                                                                                   | Modules                     |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------- |
| A sale or refund at the till                              | Money in (or out) on the ledger, against the customer                                          | POS → Ledger                |
| An invoice payment is recorded or removed                 | Money in, or a correcting entry                                                                | Invoicing → Ledger          |
| A booking is marked completed                             | A person is charged (ledger); a business gets a draft invoice. Never twice; free services skip | Bookings → Ledger/Invoicing |
| A club period is paid at the desk                         | Money in. Invoiced periods post when the invoice is paid                                       | Memberships → Ledger        |
| A club member buys at the till                            | Their plan's till discount applies automatically                                               | Memberships → POS           |
| Someone uses the till (optional setting)                  | They must be clocked in                                                                        | Staff & HR → POS            |
| Leave is approved                                         | That person's bookable slots disappear; leave over their bookings is refused                   | Staff & HR ↔ Bookings       |
| A deal is won                                             | A draft order is created for the customer, once (an event; can be switched off)                | CRM → Orders                |
| Stock falls to its reorder point                          | A reorder task for whoever handles reorders; stock back above closes it                        | Inventory → Tasks           |
| An invoice goes overdue (daily job)                       | A chase task for whoever handles collections; paying in full closes it                         | Invoicing → Tasks           |
| Something needs a sign-off                                | The approvers for the matching rule are notified; the requester hears the outcome              | Approvals → Notifications   |
| An expense is approved                                    | Money out on the ledger, so the dashboard shows profit                                         | Expenses → Ledger           |
| A product falls to its reorder point (bought)             | It joins an automatic draft purchase request, unless already requested or on order             | Inventory → Purchasing      |
| A purchase request or order is approved                   | The request can be ordered; the order can be sent                                              | Approvals → Purchasing      |
| Goods are received                                        | Accepted goods go into stock at the order's cost; the product's cost follows                   | Purchasing → Inventory      |
| Goods are returned from stock                             | They leave inventory                                                                           | Purchasing → Inventory      |
| A supplier bill is entered against an order               | It's checked against the order and what arrived; differences hold or refuse it                 | Payables ↔ Purchasing       |
| A supplier is paid                                        | Money out on the ledger; the dashboard's profit follows                                        | Payables → Ledger           |
| A return is credited                                      | The credit reduces what's owed on that supplier's bills                                        | Purchasing → Payables       |
| A product made ahead falls to its reorder point           | A draft work order for the suggested quantity, unless one is open                              | Inventory → Production      |
| A customer order with made-to-order products is confirmed | A draft work order per line, once                                                              | Orders → Production         |
| Work orders are short of bought materials                 | One click (or release) sends Purchasing a request                                              | Production → Purchasing     |
| Output is reported                                        | Materials leave stock, the product goes in at its real cost                                    | Production → Inventory      |
| A quote is accepted                                       | It can become a job at the quoted price, once                                                  | Invoicing → Jobs            |
| A job starts with a deposit / is completed                | A deposit invoice, then the final invoice less the deposit                                     | Jobs → Invoicing            |
| Materials are used on a job                               | They leave stock at their cost, counted against the job's estimate                             | Jobs → Inventory            |

The dashboard shows money in and out from every source, with the net, and each customer's page shows
what they've done across the business: money paid, membership, bookings, till
purchases and orders.

**Scheduled work:** call `GET /api/cron/daily` hourly with
`Authorization: Bearer $CRON_SECRET` to run membership renewals and reminders,
raise chase tasks for overdue invoices, and retry any event subscribers that
failed.

## License

MIT
