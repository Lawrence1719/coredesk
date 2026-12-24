# Module installer · 24 December 2026

[Foundation D1–D6](../OVERVIEW.md) and [independence cases A–E](./2026-12-23-module-independence-design.md) distinguish installation from activation. The [existing form](../../../apps/starter/src/components/features.tsx) saves business policy with module choices. The [pilot checker](../../../tests/scripts/check-pilots.mjs) discards the workspace and tests only single modules. The user approved building a reusable installer, not a deployment.

## Decisions and design

- D1 · Decided: one set of modules, chosen per business. Reuse the existing settings row and host capability list. Keep module choices separate from business policy. No new schema in the starter.
- D2 · Implementation default: Settings → Modules uses the existing organization-update permission. Choose an editable preset or individual modules. Review additions, removals, integration changes and retail blockers before applying. Server derives the organization and installed keys, rejects stale selections under the settings lock, rechecks blockers and writes a single audit record in the transaction. The existing SQL guards remain authoritative on POS and pending retail reviews. No history deletion, role grants, automatic stock conversion or enabling package dependencies.
- D3 · Implementation default: generate reusable fresh service workspaces for Inventory, POS and the pair. Include only the dependency closure and selected schema. Register the stock connector only for the pair. Refuse unknown configurations, existing destinations and nonempty databases. No arbitrary code download in Desk.
- Out of scope: a standalone web shell, in-place upgrades of extracted databases and removing historical data. Keep the suite for other combinations.

**Done when:** a second organization remains unchanged after a reviewed selection, stale and unauthorized changes fail, an open till blocks shutdown, and fresh generated workspaces pass the independent service checks including 10 received → 3 sold → 1 returned → 8 remaining.
