# Integrations delivery plan

[Design](../specs/2026-12-26-integrations-design.md) · feature/integrations · additive Drizzle migrations, disposable databases only.

1. **Registry and permissions.** Start with SQL negative cases in tests/sql/integrations.sql and route tests in tests/integration/integrations.test.ts. Add app and delivery tables, guards, membership checks and atomic audit writes. Done when another organization, an ordinary member and a revoked key all fail.
2. **Webhooks and API keys.** Bind scopes to enabled modules in the starter, read committed events through GET /api/integrations/events and deliver signed notifications after commit and from scheduled jobs. Done when two concurrent workers cannot deliver the same claim and a failed destination is independently recoverable.
3. **Calendar, contacts and email.** Reuse booking, customer and transactional email data. Done when a configured business can share only the selected records or alerts; explicitly document direction and setup.
4. **Payments and messaging.** Connect payment notifications and team alerts without granting ledger writes. Done when a receiver can distinguish new and repeated notices.
5. **Commerce and automation.** Support order exchange without bypassing the order workflow. Done when an external order can be reviewed without automatic stock movement or payment posting.
6. **Settings and rollout.** Integrate into the existing navigation, document each supported flow in the manual and test the production build locally. Before any deployment verify the migration journal, stage the upgrade first and provision provider accounts separately.

Run the integration suite with a dedicated TEST_DATABASE_URL ending in _test; run lint, typecheck, build and manual packaging. Verify no secrets are visible in list responses, audit messages or logs.
