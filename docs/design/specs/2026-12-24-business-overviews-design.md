# Phase 2I · Business workspace dashboards · 24 December 2026

[Phase 2H](./2026-12-24-workspace-overviews-design.md) added personal retail dashboards. The [navigation](../../../apps/starter/src/config/nav.ts) groups customers, deals and orders under Sales; Finance groups invoices, bills and expenses. A single feature flag per overview would hide valid combinations or expose the wrong data.

- **D1 · Confirmed direction:** reuse the editor, layout storage, range picker and trend widget for HR, Sales, Purchasing and Finance. Keep operational URLs and the dual sidebar.
- **D2 · Implementation:** derive Sales and Finance from any authorized source page. Purchasing requires purchase read. HR starts with self-service; attendance or approval alone does not grant self-service. Check the projection again for direct requests and saves. Only query enabled, permitted sources within the active organization. Use the same source list for trends.
- **D3 · Implementation:** personal leave and time entries follow the employee link. Attendance and decision rights stay separate. Expense submitters see only their own expenses unless granted read. No private HR fields, mixed-currency totals or implicit grants from saved layouts.
- **D4 · Implementation:** distinguish assigned reviews from status counts. Use HR leave for leave decisions, the existing inbox for purchases, bills and expenses, and no invented approval workflow for Sales. Omit unavailable sections without breaking saved layouts.

Done when all four render real records, restricted users can safely personalize them, partial installations work and the existing retail checks remain green. Reuse migration 0041; no new data store or site-grant model.
