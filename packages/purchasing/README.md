# Purchasing

Buying, from "we need this" to goods on the shelf: suppliers and price lists, purchase requests through approval, supplier quotes, purchase orders, receiving (with quality checks and partial deliveries) and returns. Every way of working is a switch in **Settings → Features**.

## The flow

1. **Ask.** Anyone with `purchase: request` lists what's needed: stocked products or one-off items. Estimates come from the supplier's price list (or the product's cost). Products that fall to their reorder point can be added to an automatic draft request.
2. **Approve.** Sending a request runs the [approvals engine](../approvals): no matching rule, it's approved at once; otherwise it waits for the right people.
3. **Quote (optional).** When the business asks for quotes, buyers record each supplier's prices on the approved request and choose one.
4. **Order.** An approved request becomes draft purchase orders: one to the chosen quote's supplier at the quoted prices, or one per supplier at list prices. Buyers can also order directly (unless every order must start as a request). Orders can need their own approval (a rule for purchase orders), then are marked as sent.
5. **Receive.** Each delivery records what was accepted (into stock at the order's cost, updating the product's cost) and, with quality checks on, what was rejected (not stocked, still due).
6. **Return.** Rejected goods and stocked goods can go back to the supplier; stocked goods leave inventory. When [Payables](../payables) is enabled, record a supplier credit against the return.
7. **Bill and pay.** Buyers with bill access can see linked invoices and balances on the order. With three-way matching, the next invoice starts with accepted quantities less stock returns and non-void bills, including drafts. Two-way matching uses ordered quantities instead of receipts.

## Choices per business

| Setting                                  | Options                                        |
| ---------------------------------------- | ---------------------------------------------- |
| Every order starts as a request          | on / off                                       |
| Supplier quotes                          | never / above an amount / always, and how many |
| Check goods at receiving                 | on (accepted + rejected) / off (accepted only) |
| Deliveries in parts                      | on / off (everything due must arrive at once)  |
| Over-delivery allowed                    | 0–100%                                         |
| Ask for low-stock products automatically | on / off (only for products you buy)           |

Per product: **how it's replenished** (buy, make ahead, make when ordered; making is the next modules) and a **preferred supplier**.

## Suppliers are contacts

Suppliers live in the same contacts list as customers (`customer.is_customer`, `customer.is_supplier`), with a supplier profile (payment terms, lead time, currency) and a price list. A company you buy from and sell to is one record; mark it as a supplier on its customer page. Supplier-only contacts stay out of the customer list.

## Guarantees

- Numbers (PR-, PO-, GR-, RT-) come from row-locked counters: never repeated.
- Receiving locks the order: racing deliveries can't take in more than ordered (plus tolerance). Only an identical delivery may replay a key. The receiving form sends previously accepted and rejected quantities, so a stale tab cannot post over a newer delivery.
- Receiving and stock returns respect assigned locations. Stock products cannot be moved with Inventory switched off. A live supplier bill prevents order cancellation.
- Order lines are fixed once an order leaves draft (database trigger); closed and cancelled orders are final; only drafts can be deleted.
- Receipts and returns are append-only (triggers). Returns can't exceed what arrived.
- A request line is on at most one live order (unique index). Cancelling an order frees its lines.
- Every reference (supplier, product, location, department) is checked against the organization, and composite foreign keys enforce it in SQL.

## Events

`purchase_request.approved`, `purchase_order.approved`, `purchase_order.sent`, `goods.received`, `purchase.returned`. The starter wires `approval.decided` → `settleRequest` / `settleOrder`, and `stock.low` → `requestLowStock`.

## Setup

`pnpm --filter @templates/db db:migrate` creates the tables. It needs CRM (contacts), Inventory, Approvals, Business features, Business events and Audit.
