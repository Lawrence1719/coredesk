# Dependency upgrades and version history

[Developer guide](DEVELOPER.md) · [Manual](manual/index.html#upgrades) · [Deployment and recovery](manual/index.html#launch)

Use this process to change the stack without silently changing deployed shops. **A proposed version is not a supported version.** Keep the current production artifact, configuration reference and database migration level until the replacement has passed review.

## Sources of truth

- [pnpm workspace](../pnpm-workspace.yaml): default catalog of exact direct versions. Use `"catalog:"` for external dependencies, `"workspace:*"` for local packages and explicit compatible ranges for peers. For a new library add a catalog entry and a reference in the consuming package. Avoid broadening release-age exceptions. Remove obsolete exceptions when the corresponding versions move on.
- [Lockfile](../pnpm-lock.yaml): resolved graph, including transitive dependencies. Commit it with the catalog and manifest changes. Do not edit resolved entries by hand. The [retail generator](../scripts/create-modules.mjs) copies both workspace configuration and lockfile; previously generated projects are independent and need their own upgrade.
- [Root manifest](../package.json): pnpm version and Node engine floor. The [CI workflow](../.github/workflows/ci.yml) defines the tested runtime baseline; the [Compose file](../docker-compose.yml) selects the local database major. Keep CI, the [security workflow](../.github/workflows/dependency-review.yml), local setup and deployment configuration aligned when promoting a version.

## Detect and triage

Once present on GitHub’s default branch with the relevant features enabled, [Dependabot](../.github/dependabot.yml) checks the root pnpm workspace, GitHub Actions and Docker Compose weekly. The [Dependency review workflow](../.github/workflows/dependency-review.yml) runs Mondays at 01:23 UTC, on manual dispatch and on pull requests touching package manifests, workspace settings, the lockfile or the review workflow itself. It has read-only repository access and checks the lockfile against registry advisories. Moderate, high and critical findings fail that job; the separate CI job checks compatibility. Inspect a failed run: distinguish an advisory from an unavailable registry. Enable GitHub Dependabot alerts and security updates in repository settings for advisory-driven notifications. Neither workflow merges nor deploys updates.

Run `pnpm -r outdated` to cross-check available versions, including catalog entries, and `pnpm audit` for the full security report. An outdated version is not necessarily vulnerable. A reported dependency is not itself proof that an affected code path is reachable. Trace the relevant dependency and usage, record the advisory, prioritize a supported fix and rerun the scan. Do not suppress an advisory to turn a check green.

| Change                          | Review and rollout                                                                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Security                        | Triage critical/high findings promptly. Check the affected environment and parent library, isolate the fix, exercise affected flows and record any remaining risk. Review lower severities in the regular maintenance cycle. |
| Patch                           | Read release notes, keep the diff small and run CI. Review pre-1.0 changes for possible breaks even if the number looks small.                                                                                               |
| Minor                           | Verify defaults, deprecated APIs, migrations and integrations. Test the affected workflow in staging before rollout.                                                                                                         |
| Major or persistent data change | Use a dedicated branch, record breaking changes, test old data, rehearse rollback, and get release-owner approval. Never upgrade the only working copy.                                                                      |

## Verify a candidate

1. Record the baseline revision, Node, pnpm and PostgreSQL versions, migration level and modules. Start from a green baseline, noting existing advisories. Use an isolated branch and disposable services; never use production credentials in CI.
2. Change one compatible family at a time. Keep React and React DOM aligned; review Next.js and React peer ranges together. Review Tailwind with its PostCSS plugin, Drizzle ORM with Kit, and Better Auth with its adapter and authentication tables. Read the installed Next.js upgrade guide and migration notes for the target version. Test existing sessions and role checks on auth changes.
3. Regenerate and inspect the lockfile. Run from the repository root with **only disposable database URLs**. The integration harness **drops and recreates** the database named by `TEST_DATABASE_URL`; it must end in `_test`. The separate `DATABASE_URL` below must point at an empty scratch database, not the local development volume. Use a test role able to create the pilot databases. Set a temporary auth secret and local origin for the build.

```sh
pnpm install --lockfile-only
git diff -- pnpm-workspace.yaml pnpm-lock.yaml
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm check:stack
pnpm lint
pnpm typecheck
# Only after configuring isolated DATABASE_URL and TEST_DATABASE_URL:
pnpm --filter @templates/db db:migrate
pnpm --filter @templates/db db:migrate
pnpm test
node --experimental-strip-types tests/scripts/check-pilots.mjs --standalone --workflows
pnpm build
pnpm audit
```

4. On GitHub, choose **Actions → CI → Run workflow**, select the candidate branch, then choose Node and PostgreSQL. Start with 24/17, then vary one axis (26/17 or 24/18 or 24/19) before trying the combination. The normal push/PR path stays at 24/17. A fresh service tests schema creation and repeat startup, **not** conversion of a populated database. For an application dependency upgrade, change the catalog on that branch; the menu changes only the runtimes.
5. In staging, test sign-up/sign-in, organization switch, revoked access, module-off behavior, Inventory only, POS only and Shop. Receive 10, sell 3, retry the same sale, return 1: expect 8 units, one sale and one refund. Approve an expense, retry a failed settlement, verify one ledger post. Check relevant imports, exports, events and scheduled work. Keep outbound mail and payments in test mode.
6. Record evidence, reviewer, rollout decision and recovery point below. Approval precedes production. After release check error rates, job backlog, login and sample balances. A failed check is an investigation, not an instruction to force installation.

## Database changes

A **schema migration** changes application tables. Test it on an empty database and a sanitized restore of the previous version. Apply additions before switching readers/writers; backfill and reconcile before dropping old columns in a later release. Compare record counts, stock by location and cash by source, currency and posting day. Never rewrite a migration that others have applied.

### Local PostgreSQL versions

The [Compose service](../docker-compose.yml) selects a [matched image and data volume](../docker-compose.postgres.yml). Without `POSTGRES_MAJOR`, existing installations use PostgreSQL 17 and `pgdata`. New copies of [the environment example](../.env.example) select 19 and `pgdata19`. The 19 image mounts the parent directory because PostgreSQL 18+ uses a [versioned data path](https://github.com/docker-library/docs/blob/master/postgres/README.md#pgdata).

Changing this setting switches clusters, **not** data. To move a local shop, stop writers, back up 17 with `pg_dump -Fc`, verify the archive, stop the old service and start 19 with `docker compose up -d --wait postgres`. Restore into the empty target with `pg_restore --exit-on-error` before running the launcher. Verify migration history, extensions, record counts and sign-in. To roll back before accepting writes, stop 19 and restore the previous setting. Never use `down -v` on a shop. Hosted databases are configured separately.

A **PostgreSQL major change** changes the server and data format. Do not point a new major image at the old volume. Take a verified backup, check extension support (including `btree_gist`), create a separate target and rehearse dump/restore or [PostgreSQL’s supported upgrade procedure](https://www.postgresql.org/docs/current/upgrading.html). Time the cutover and validate the target with the intended runtime role. Keep the original volume and verified backup until reconciliation is signed off.

**Rollback:** stop affected writes and jobs; preserve new transactions, uploads and logs. If the schema remains compatible, redeploy the previous artifact and configuration, including its lockfile. Otherwise restore the matched database and object snapshots to isolation, reconcile transactions since the snapshot and verify the application before rerouting traffic. Never blindly reverse a migration, replay external charges or delete the original volume. Follow the [recovery checklist](manual/index.html#launch).

## Version history

### 2026-12-24 — Catalog and upgrade checks (local, not deployed)

- **Before → after:** per-workspace pins and ranges → 34 exact catalog pins across 33 workspace projects. All 555 locked package records and resolution snapshots were unchanged, as were all importer resolutions. No application dependency or database major was upgraded. [Baseline versions](DEVELOPER.md#what-runs-where).
- **Evidence:** frozen offline install, strict peer option, catalog checks, 31 type-check tasks, 577 integration tests, production build and three generated retail workflows passed on Node 24 / PostgreSQL 17. A temporary manifest with a direct pin and a mismatched Tailwind pair was rejected. A fresh PostgreSQL 17 database stayed at 44 applied migrations after a second startup. Both new manual chapters were checked at phone and desktop widths.
- **Not yet verified:** the isolated PostgreSQL 18 image download timed out; no PostgreSQL 18 compatibility result is claimed. Node 26 is also a candidate, not a tested baseline. Remote workflow activation and staging sign-off are separate.
- **Initial scan:** one high and three moderate findings. The follow-up below resolves them without changing the runtime baseline.
- **Recovery:** revert the catalog, manifest and lockfile changes together at the code level. This change requires no database rollback.

### 2026-12-24 — Four dependency advisories resolved (local, not deployed)

| Dependency                                                    | Before → after    | How it is selected                               |
| ------------------------------------------------------------- | ----------------- | ------------------------------------------------ |
| [fflate](https://github.com/advisories/GHSA-px8p-9vwx-vf98)   | 0.8.2 → 0.8.3     | Direct catalog pin for workbook inspection       |
| [unzipper](https://github.com/advisories/GHSA-2756-j7rr-9464) | 0.10.14 → 0.12.5  | Override scoped to ExcelJS 4.4.0                 |
| [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq)     | 8.3.2 → 11.1.1    | Override scoped to ExcelJS 4.4.0                 |
| [esbuild](https://github.com/advisories/GHSA-67mh-4wv8-2f99)  | 0.18.20 → 0.25.12 | Override scoped to @esbuild-kit/core-utils 3.3.2 |

- **Compatibility:** [Next.js](../apps/starter/next.config.ts) now loads ExcelJS through Node on the server. Bundling the updated ZIP library tried to resolve an optional S3 adapter that Desk does not use. No AWS SDK or new storage service is required.
- **Evidence:** the full and production-only audits reported no known vulnerabilities. The full scan covered 458 locked packages, with no ignored advisories. Clean frozen install, catalog check, lint, type checks, production build, 577 tests and Inventory, POS and Shop pilots passed. Two startup migrations on an isolated PostgreSQL 17 database left the same 44 entries. Authenticated inventory template and data exports reopened as XLSX with the expected columns.
- **Scope:** Desk uses [buffer-based workbook import](../apps/starter/src/lib/read-spreadsheet.ts) and [export](../apps/starter/src/lib/spreadsheet-export.ts). An additional probe of ExcelJS’s unused streaming reader failed on the same formatted workbook both before and after the change. Test that path separately before adopting it.
- **Maintenance:** the [three overrides](../pnpm-workspace.yaml) target exact parent versions. When a parent changes, check the resolved children, remove obsolete overrides and rerun the audit, [spreadsheet tests](../tests/integration/spreadsheet.test.ts), migration check and production build. No database rollback is required. Restoring the old dependency set would reintroduce the findings; prefer a corrected build.

For the next entry record: date and revision/PR, reason and advisories, old → new versions, migrations and compatibility, tested runtime combinations and workflow results, staging reviewer and decision, backup reference (not credentials), rollback plan and post-release outcome.

### 2026-12-25 — Dependabot updates #1–#9

- Local database: separate PostgreSQL 19 support as above; CI retains the production baseline of 17 and offers 19 for manual runs. No schema migrations or hosted database change.
- Runtime: React and React DOM 19.3.0 → 19.3.1 with matching workspace development pins, React types 19.3.0 → 19.3.4, Postgres.js 4.1.0 → 4.3.0, Recharts 3.10.1 → 3.11.3. pdfmake 0.2.20 → 0.3.16 and types 0.2.11 → 0.3.6 use the [promise API](https://pdfmake.github.io/docs/0.3/migration-from-0.1/) and explicit browser font registration.
- Tooling: Biome 2.6.6 → 2.6.11, checkout and setup-node v5 → v7, pnpm/action-setup v4 → v6. The audit-only job no longer tries to save an empty install cache. The advisory threshold is unchanged.
- Recovery: roll the application and lockfile back together. Keep the selected local database major and volume paired; do not start the old Compose file against a 19 installation expecting to see its records.
