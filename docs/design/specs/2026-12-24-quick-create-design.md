# Phase 2N · Quick Create

Desk has a shared top bar, but creating a record requires navigating away. The modules already own their forms, validation and posting rules.

- **D1 · Discovery.** Add one + New menu to the starter's existing top-bar slot. Offer customer, product, invoice, expense and task only for enabled destinations with the actual write permission. Omit the menu when empty.
- **D2 · Context.** Open the existing form over the current workspace. Load just the selected form and its organization-scoped choices on demand. Reuse module defaults. If an invoice needs its first customer, offer creation only if authorized.
- **D3 · Writes.** Recheck module and permission in the original action, including inventory site profiles. Reject a stale business before writing. Save invoices as drafts, route expenses through normal approvals and assign quick tasks to the viewer.
- **D4 · Return.** Preserve the current page and filters. Show validation in place and an explicit outcome with a link to the new record. Keep keyboard and compact mobile access.

Done when the [checks](../plans/2026-12-24-quick-create.md) pass on disposable data. No new schema or alternate writer.
