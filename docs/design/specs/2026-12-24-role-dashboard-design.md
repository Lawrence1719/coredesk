# Phase 2G · Role-aware Desk · 24 December 2026

The existing dashboard and CSV show member and invitation metrics to every signed-in member. Neither uses Desk D's module links or the user's assigned sites. A cashier needs the right till, not staffing totals. Keep one home page, not separate dashboards per role name.

- **D1 · Confirmed:** reuse the installed, enabled, authorized Desk navigation as the starting point. Recompute per request and organization. Keep server checks on destinations. Never accept a role or site from the URL.
- **D2 · Implementation:** apply tenant, site and personal predicates before aggregation, including the comparison period and CSV. Restrict organization reports by capability. Suppress unscoped ledger/audit views for site profiles; only show raw activity on a fully enabled suite with audit access. No new storage or writes.
- **D3 · Implementation:** current work is independent of report dates. Separate assigned decisions from approved work; use existing approval resolution and link to the guarded workflow. Use visible balances, operating rights on the specific till and the user's tasks. Show setup only to owners.
- **D4 · Implementation:** keep both rails. Lead with current work and shortcuts, then period comparisons, progressive disclosure for additional metrics and permitted detailed reports. A member without reports still gets a working home and no CSV.

Done when different people in the same business have distinct, tested data and links, switching modules or withdrawing a grant changes the next request, and narrow screens can reach the same actions. Non-retail modules retain existing organization/self permission semantics. No independently packaged web shell or new approval policy.
