# Bills to pay (payables)

What the business owes suppliers: supplier bills checked against purchase orders and deliveries, approval, payments (money out on the ledger), credits for returns, and what's owed by age.

## The flow

1. **Enter the bill.** From a purchase order (lines start at what arrived and isn't billed yet) or on its own (rent, a repair). The supplier's invoice number is required; the same one twice is refused. The due date follows the order's (or supplier's) payment terms unless you set it.
2. **Check it (the match).** Against the order, as the business chooses:
   - **Three-way:** billed quantities within what actually arrived (accepted, less returned), prices within the order's.
   - **Two-way:** quantities within what was ordered, prices within the order's.
   - **None:** no check.
     Quantities other live bills already billed count. Leeway for price and quantity is a percentage.
3. **Mismatch:** either refuse the bill, or put it **on hold** with the differences listed. Fix it and check again, or someone with `payable: manage` releases it with a reason (recorded in the audit log).
4. **Approve.** Through the [approvals engine](../approvals): no rule, approved at once.
5. **Pay.** Part or all, any number of times. Each payment is **money out** on the ledger in the same transaction, so the dashboard reflects the cash outflow. A payment recorded by mistake can be removed: the ledger gets a correcting entry.
6. **Credit.** A return to the supplier becomes a credit (at most its value, once). Use a credit on any of that supplier's open bills to owe less.

## Choices per business (Settings → Features)

| Setting                   | Options                            |
| ------------------------- | ---------------------------------- |
| Check bills               | three-way / two-way / none         |
| When it doesn't match     | hold / refuse                      |
| Price and quantity leeway | 0–100%                             |
| Pay within                | days, when a supplier has no terms |

## Guarantees

- Paying locks the bill: racing payments never pay more than is owed (and a check constraint keeps paid + credited ≤ total). An identical retry returns the original payment. A different bill, amount, date, method or reference cannot reuse its key. The payment form also checks its last known balance, even for a small partial payment.
- Creating and submitting is one transaction: a refused mismatch leaves no draft or reserved invoice reference. An explicit draft is still saved independently. Releasing a hold checks the current matching policy and differences again.
- Checking a bill locks its order's lines, so two bills can't both use the same received goods.
- Lines and amounts are fixed once a bill is sent for approval; approved bills can't be edited and void bills are final (database triggers). Only drafts can be deleted.
- Credits and their applications are append-only. One credit per return.
- Every reference (supplier, order, return) must belong to the organization (composite foreign keys).

## Events

`bill.approved`, `bill.paid`, `supplier.paid`, `supplier.credited`. The starter wires `approval.decided` → `settleBill`.

## Setup

`pnpm --filter @templates/db db:migrate` creates the tables. It needs Purchasing, the money ledger, Approvals, Business features, Business events and Audit.
