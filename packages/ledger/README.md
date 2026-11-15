# Money ledger

One append-only record of money in, from every module: sales and refunds at the till, invoice payments (and removed payments), finished bookings paid at the visit, and club periods paid at the desk.

## How it works

- Modules call `recordMoney(tx, …)` **inside the same transaction** as the record the money comes from, so the ledger and the module can never disagree.
- Rows are never edited or deleted (a database trigger refuses it). A refund or a removed payment is a new, negative row.
- Each row points back at what it came from (`refType`, `refId`) and, when known, at the CRM customer.

## Reading it

```ts
import { customerMoney, moneyByDay } from "@templates/ledger"

const series = await moneyByDay(orgId, { days: 30, timeZone: "Asia/Manila" }) // per currency, per day, per source
const mae = await customerMoney(orgId, customerId) // totals by source, latest entries
```

The starter's dashboard and each customer's page read from it.

## Setup

`pnpm --filter @templates/db db:migrate` creates the `money_entry` table and its trigger. It needs the Auth and CRM modules.
