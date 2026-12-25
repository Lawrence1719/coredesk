# Shared Contacts workspace · 26 December 2026

[Overview](../OVERVIEW.md) · [Delivery plan](../plans/2026-12-26-contacts.md)

## Problem and goal

[Sales and Buying](../../../apps/starter/src/config/nav.ts) lead to separate lists even though the [CRM records](../../../packages/db/src/schema/crm.ts) already support both roles, multiple addresses and company representatives. Find a person or business once without guessing which department owns the relationship.

## Decisions and rules

- D1 · Approved: put Contacts between Inventory and Sales; retain the existing customer and supplier workflows. No new mandatory module, duplicate identity or independent access grant. When a supplier starts buying, add the customer role to its original row with both teams’ write permissions, required customer fields, activity and audit in one transaction. The existing customer-to-supplier action covers the reverse.
- D2 · Approved: only show the active organization's enabled and readable roles. Check access before search, totals, duplicate comparison, history and export. CRM people, notes and tags require customer access; money and document details require their own modules and permissions.
- D3 · Proposed: matching names, emails and normalized phone numbers are suggestions, never proof. An owner reviews two original records and chooses the primary. Merge only in the directory; keep old codes, people, addresses, invoices, orders and payments with the originals. Undo by separating a record, not by reconstructing history.
- D4 · Proposed: composite tenant keys, single primary per secondary, no cycles or chains. Serialize linking, verify owner membership and reject stale requests; audit with the change. Server sessions provide authenticated actors, not per-user PostgreSQL logins.
- D5 · Proposed: reuse existing types, tags and address defaults. Salutations are optional for named contacts. No gender requirement, template engine or new master-data taxonomy.

## Workflow and acceptance

Open overview → search a role/type or address → open profile → follow the permitted source to edit → return to check the timeline. Review possible duplicates with both identities visible before changing the directory. Missing access produces no rows or export. Empty views offer relevant creation paths. Verify reversible links in SQL and service tests, role changes, tenant boundaries, CSV/Excel and desktop/mobile layouts before release.
