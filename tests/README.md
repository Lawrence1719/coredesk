# Integration tests

Run against a real Postgres database (`templates_test`, recreated on every run) and the real Better Auth handler, called in-process.

```bash
docker compose up -d   # from the repo root
pnpm test
```

- `setup/global.ts` — drops and recreates the test database, applies all migrations. Refuses to touch a database whose name doesn't end in `_test`.
- `setup/client.ts` — `TestClient` keeps cookies and a unique IP per user (so rate limits don't leak between tests); helpers `newUser`, `newOrgOwner`, `addMember`.
- `setup/next-headers.ts` — stands in for `next/headers` so server code sees the in-flight test request.

Override the database with `TEST_DATABASE_URL`.

## Production recovery rehearsal

With dependencies installed and a local Docker engine running, run `pnpm --filter @templates/tests run pilot:production` from the root. [The runner](scripts/rehearse-production.mjs) creates its own loopback-only PostgreSQL 17 container, uses random credentials and removes it on exit. Do not supply a hosted database.

1. Migrate to 0047, insert a [released legacy order](sql/production-legacy.sql), apply the remaining migrations and finish it without a new route or a retrospective estimate.
2. Run [three pilot businesses](integration/production-pilot.test.ts). Dump their database and restore it into an empty database in one transaction. Compare every row in the public and Drizzle tables before making further writes.
3. [Resume on the restored copy](scripts/verify-production.mjs): replay a Basic submission with its original key, finish the Standard card, and inspect and receive the Advanced batch. Verify stock, accepted cost, outstanding WIP and the count of movements and events.

The regular suite runs the three business scenarios. The separate CI step also runs the upgrade and restore. Neither replaces a hosted recovery drill or business acceptance.
