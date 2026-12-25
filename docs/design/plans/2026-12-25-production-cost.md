# P6 · Cost, time and performance

[Acceptance criteria](../specs/2026-12-25-production-expansion-design.md) · [Operator walkthrough](../2026-12-25-production-workflows.md)

1. Freeze the estimate at release from the order’s actual input plan, currency, standard labor and costing options. Never backfill earlier orders from today’s prices. Prove it cannot be rewritten.
2. For a synchronized handoff, a dispatcher can request independent review of stopped segments in Approvals. Bind the decision to the work order, segment count and previously reported quantity. A new segment invalidates that snapshot. Use approved effort instead of the fallback, never both. Keep rework separate.
3. Compute order-to-date balances from issues net of returns, completion costs, remaining quality slices and receipt/disposal history. Show accepted-output variance separately from volume. Check $66 in = $60 receipts + $6 loss + $0 WIP. Never post a journal, attendance or pay.
4. Filter by permitted location, product, release period, currency and order. Restrict cost review and HR comparisons independently. Do not send rates to operators. Test absent denominators, partial inspection, stale approval, repeated reports and cross-site requests. Verify the mobile and desktop report and role-aware Workflow map.
