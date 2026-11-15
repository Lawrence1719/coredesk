# Money ledger

One append-only record of money in and out, from every module. In: sales and refunds at the till, invoice payments (and removed payments), finished bookings paid at the visit, and club periods paid at the desk. Out: approved expenses and supplier payments (payroll as that module arrives).

## How it works

- Modules call `recordMoney(tx, …)` **inside the same transaction** as the record the money comes from, so the ledger and the module can never disagree.
- Money in is positive and money out is negative. Rows are never edited or deleted (a database trigger refuses it); a refund or a removed payment is a new row with the opposite sign.
- Each row points back at what it came from (`refType`, `refId`) and, when known, at the CRM customer.

## Reading it

```ts
import { customerMoney, moneyByDay, moneyFlow } from "@templates/ledger"

const series = await moneyByDay(orgId, { days: 30, timeZone: "Asia/Manila" }) // per currency, per day, per source
const flow = await moneyFlow(orgId, { days: 30, timeZone: "Asia/Manila" }) // in, out and net per day, plus totals
const mae = await customerMoney(orgId, customerId) // totals by source, latest entries
```

The starter's dashboard and each customer's page read from it.

## Setup

`pnpm --filter @templates/db db:migrate` creates the `money_entry` table and its trigger. It needs the Auth and CRM modules.
