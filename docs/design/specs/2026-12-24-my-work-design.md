# Phase 2K · My Work

The [workflow map](./2026-12-24-workflow-map-design.md) describes responsibilities, not assignments. The dashboard shows urgent counts, while Tasks, Approvals and HR hold separate records. Looking only at a recent history window can hide an older decision or approved transaction.

- **D1 · One queue.** Add My Work to Desk and Dashboard. Use the authenticated organization, current employee and enabled destinations, never a user supplied in the URL. Only include open assigned tasks, decisions for the current step, pending leave the viewer may decide, and approved retail work they can complete.
- **D2 · Action, not history.** Keep own and delegated execution distinct, include each once and check current grants. Do not infer decision rights from document visibility. Keep private reasons, payloads and unrelated records off the page. Existing writers still recheck authority and current transaction details.
- **D3 · Routing.** Open the exact record in the existing screen. No new mutations or parallel workflow state. Do not cap pending items before filtering for the viewer. Keep recent-history limits separate.
- **D4 · Find work.** Put overdue and today's tasks first using business time, then completions and reviews, then future or undated tasks. Offer type filters, search, pagination, empty states and a mobile list.

Done when the [checks](../plans/2026-12-24-my-work.md) pass on disposable data. No schema change.
