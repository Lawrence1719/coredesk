# Service collections · implementation

[Design](../specs/2026-12-25-service-collections-design.md). Local only, preserve earlier changes and use a disposable PostgreSQL database. No hosted changes.

1. Extend [connection tests](../../../tests/integration/connections.test.ts) for unpaid completion, stale tabs, partial payment and deferred membership. Run focused Vitest before and after; old behavior should fail.
2. Add booking snapshots and receipt metadata to the Drizzle schema and migration 0047. Follow [ledger protections](../../../packages/db/drizzle/0023_ledger_rules.sql); run direct SQL negative cases inside a rolled-back test.
3. Add shared collection reads and a validated server action scoped by organization, module and permission. Keep company drafts, free and immediate paid periods distinct.
4. Use shared form controls on both record pages, list unpaid work and verify the Finance cash report. Check the production build on desktop and mobile, run the suite, update guides, then document staging requirements.
