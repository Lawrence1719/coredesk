# Expenses

Money spent outside purchasing: rent, bills, a taxi, a repair. Anyone can record one; approved expenses go into the money ledger as money out, so the dashboard reflects cash outflows, not profit.

## How it works

- `submitExpense(ctx, input)` saves the expense and asks the approvals engine. No matching rule (or approvals off): it's approved and posted at once. Otherwise it waits.
- When the last approver decides, the app's `expenses.settle` subscriber calls `settleExpense`: approved posts it to the ledger (a negative `expense` entry) and emits `expense.approved`; rejected marks it rejected. Safe to run twice.
- `cancelExpense` withdraws a waiting expense (the person who submitted it, or someone with `expense: manage`) and cancels its approval request.

Members submit and see their own; owners and admins see everyone's.

Approval rules can target a category ("equipment" needs the owner) or a department (the department head signs off).

## Setup

`pnpm --filter @templates/db db:migrate` creates the `expense` table. It needs Approvals, the money ledger, Staff & HR (departments) and Business events.
