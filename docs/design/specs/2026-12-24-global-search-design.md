# Phase 2M · Global Search

The existing Desk palette only matches navigation labels and actions. Finding an invoice, a product or a task requires knowing its module first.

- **D1 · One entry point.** Extend the top bar and Ctrl/⌘ K. Keep local navigation and theme actions, even in hosts with no record provider. Return typed record links, not a second set of editing flows.
- **D2 · Server authority.** Recompute membership, destinations and enabled modules on each request. Scope every source by business before ranking. Apply register rights to receipts, own-only expense rules and active directory limits. Do not search private HR fields, file contents or financial notes.
- **D3 · Useful matches.** Match literal text case-insensitively, rank exact identifiers before prefixes and substrings, and page with stable tie-breakers. Include standalone POS goods and services without depending on Inventory. Use real record destinations, authorized directory results and protected file downloads.
- **D4 · Freshness.** Use live, bounded queries, no replicated index or browser persistence. Debounce, cancel stale requests, clear on close and reject a changed membership. Include loading, error, empty and keyboard states.

Done when [these checks](../plans/2026-12-24-global-search.md) pass. No schema change.
