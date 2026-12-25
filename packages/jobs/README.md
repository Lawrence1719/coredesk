# Jobs

Custom work for a customer, made or done to their spec: a gate, a counter, a kitchen, a machine overhaul. A job moves through the business's stages, collects the materials and labour it really used, can wait for the customer's sign-off, and is billed at the quoted price (with an optional deposit) or at cost plus a markup.

## The flow

1. **Create** a job, or **make one from a quote** (sent or accepted): the customer, the work on the quote, and its total as the fixed price. A quote becomes at most one live job.
2. **Start.** With a deposit set on a fixed price, a deposit invoice is drafted.
3. **Work through the stages.** Each stage is marked done by someone, with an optional note. The stages are copied from Settings → Features when the job is made.
4. **Log what it took.** Time (minutes, by whom, at the job's rate or their own), materials taken from stock at their current cost, and other costs (subcontractors, coatings, delivery). A mistake can be removed while the job is open; materials go back into stock.
5. **Sign-off** (optional): after the last stage, the job waits until the customer's sign-off is recorded.
6. **Complete**, then **make the final invoice**: the price, less the deposit invoiced. Once per job.

Each job shows its **estimate against actual** (materials, labour, other) and the margin, as it goes.

## Stock and corrections

**Material from stock** requires an open job with a stock location, job logging rights and permission to move inventory there. Choose a product in the job currency. The issue and the cost entry commit together at the same unit cost. For example, taking 3 m at $8/m reduces stock by 3 m and increases actual job cost by $24. It is not a second supplier payment.

To correct a mistake, remove the entry while the job is open. This requires job write access and, for materials, permission to return stock at that location. The original stock movement remains in history. A retry with the same request ID cannot issue the material again, even after reversal. A deliberate new issue needs a new ID.

For integrations: keep a stable `requestId` UUID when retrying `useMaterial`. Pass the server-derived `{ canReturnStock }` option to `removeCost`; never take this flag from the browser. The service checks site access inside the transaction.

## Choices per business (Settings → Features)

| Setting           | Options                                                  |
| ----------------- | -------------------------------------------------------- |
| Stages            | your own list, 1–12                                      |
| New jobs bill     | fixed price / cost plus markup (percent)                 |
| Deposit           | percent of a fixed price, invoiced on start (0 for none) |
| Labour per hour   | default rate for time logged                             |
| Customer sign-off | required before completing, or not                       |

## Guarantees

- Starting, stages, costs, sign-off and completion lock the job row; each stage is logged once (unique index) and the stage log is append-only.
- Materials leave stock in the same transaction as the cost entry; if there isn't enough, nothing moves.
- Completed and cancelled jobs are final, and so are their costs (triggers). Only jobs that haven't started can be deleted.
- The final invoice is claimed once per job, even if two people click at once.
- Customers, locations and people must belong to the organization (composite foreign keys and checks).

## Events

`job.started`, `job.completed` (with price and cost, for margin reporting).

## Setup

`pnpm --filter @templates/db db:migrate` creates the tables. It needs CRM, Inventory, Invoicing, Business features, Business events and Audit.
