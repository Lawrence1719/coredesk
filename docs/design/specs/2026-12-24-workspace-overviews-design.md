# Phase 2H · Personal workspace overviews · 24 December 2026

[Desk D](../OVERVIEW.md#desk-navigation--design-d) has a shared [home](./2026-12-24-role-dashboard-design.md), but its [Inventory and POS rail entries](../../../apps/starter/src/config/nav.ts) open operational pages. Users need a personal overview without changing anybody else's view.

- **D1 · Confirmed direction:** make Overview the first destination in each of these workspaces. Keep the existing product, register, receipt and movement URLs. Use the same role, feature and site checks as Desk.
- **D2 · Proposed implementation:** persist only display preferences: section order, hidden sections and default comparison period. Key by membership and workspace, cascade on membership removal. Never store queries, destinations, permissions, site IDs or results. Authenticated requests resolve the current membership; stale forms must not save under another account.
- **D3 · Proposed implementation:** show today's till totals or live stock levels, registers or replenishment needs, recent records, assigned decisions/completions and period comparisons. Never aggregate unassigned sites. Only show till actions where selling and shift ownership allow it. A range change is temporary and affects trends only.
- **D4 · Proposed implementation:** one shared editor with named move buttons, visibility controls, default period, restore, cancel and save. Keep one section minimum. Do not load data for hidden sections. Invalid saved layouts fall back to defaults; malformed submissions fail closed.

Done when the two overviews work in single-module and shop configurations, people cannot edit each other's layouts, role changes override saved preferences, and the editor works with a keyboard and phone. No global role templates or business-policy changes.
