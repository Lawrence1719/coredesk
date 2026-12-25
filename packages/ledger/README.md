# Money ledger

One append-only record of money in and out, from every module. In: sales and refunds at the till, invoice payments (and removed payments), receipts for completed visits, and membership payments. Out: approved expenses, supplier payments and recorded payroll payments.

## How it works

- Modules call `recordMoney(tx, …)` **inside the same transaction** as the record the money comes from, so the ledger and the module can never disagree.
- [Payroll](../hr/README.md#weekly-payroll) posts through the payroll payment trigger, not a second call to `recordMoney`. A `payroll_run` reference identifies the locked run, with one entry per nonzero currency. Approval alone creates no ledger entries.
- Money in is positive and money out is negative. Rows are never edited or deleted (a database trigger refuses it); a refund or a removed payment is a new row with the opposite sign.
- Each row points back at what it came from (`refType`, `refId`) and, when known, at the CRM customer.

## Service collections

[Migration 0047](../db/drizzle/0047_service_collections.sql) adds a read-only balance view and receipt checks. The [collection action](../../apps/starter/src/app/actions/service-collections.ts) uses the active organization, verifies module permissions, and records the receipt and audit entry together. The server supplies the actor; do not grant clients direct database credentials. The database locks the charge, checks the actor's role, amount, currency and previous total, and rejects a reused step. If a request times out, reload the record and check receipts before retrying. Do not record invoice receipts here.

## Reading it

```ts
import { customerMoney, moneyByDay, moneyFlow } from "@templates/ledger"

const series = await moneyByDay(orgId, { days: 30, timeZone: "Asia/Manila" }) // per currency, per day, per source
const flow = await moneyFlow(orgId, { days: 30, timeZone: "Asia/Manila" }) // in, out and net per day, plus totals
const mae = await customerMoney(orgId, customerId) // totals by source, latest entries
```

The starter's dashboard and Finance overview use the [same source and permission checks](../../apps/starter/src/lib/cash-report.ts). Pass only permitted sources to the ledger: it aggregates the organization, not individual sites. The starter withholds the cash report and its downloads from site-restricted staff.

### Reading Finance → Overview

- The top links show current unpaid invoices, direct service balances when open, payable supplier bills net of payments and applied credits, and expenses awaiting approval. Overdue means due before today in the business time zone. Changing the reporting period does not change these balances.
- Cash flow covers the last 7, 30 or 90 local calendar days including today, using the ledger posting timestamp, not a backdated payment date. A sale invoiced on credit contributes when paid, not when ordered or invoiced. An approved expense contributes when posted. This is recorded activity, not profit or a bank balance.
- Daily amounts, CSV and Excel report each currency separately. Source columns carry their original signs; Out shows ordinary spending as positive. Refunds and corrections reduce the corresponding In or Out and can make it negative. Net equals In minus Out, or the sum of the signed sources.
- The separate records-created chart counts documents by UTC day. It is not a cash measure.

## Setup

`pnpm --filter @templates/db db:migrate` creates the `money_entry` table and its trigger. It needs the Auth and CRM modules.
