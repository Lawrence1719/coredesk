# CoreDesk · personal demo

Keep the portfolio and the running ERP separate. The portfolio only needs a link to the demo. It does not need database credentials, auth secrets or a copy of the CoreDesk server. A new CoreDesk release should not redeploy the portfolio.

| Environment   | App                                                                  | Database                                                           |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Development   | Local Next.js                                                        | OrbStack PostgreSQL, existing development records                  |
| QA            | Local production build or a protected preview                        | Isolated disposable PostgreSQL with fictional data                 |
| Personal demo | Separate [Vercel Hobby](https://vercel.com/docs/plans/hobby) project | Dedicated [Neon Free](https://neon.com/pricing) PostgreSQL project |

The hosted row describes the personal demo deployment, not a shared customer service. Use personal accounts only. Check both dashboards for the free tier before creating resources. Stay within included quotas; pause the demo rather than enabling paid features. [Hobby terms](https://vercel.com/legal/terms) limit use to personal or non-commercial projects. This is not a plan for running a customer's live business.

### Dependabot previews

When all three server variables (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`) are absent, Vercel previews of `dependabot/*` branches run the full Next.js build but serve only a build notice. GitHub CI exercises the application against disposable PostgreSQL. For interactive QA, use a protected preview with its own database and auth settings. Never copy production credentials into a pull request.

## Prepare the hosted demo

1. Create an empty PostgreSQL 17 database on Neon Free. Do not upload a development dump. Save the direct and pooled TLS connection strings in a secret manager.
2. From the reviewed release at the repository root, install with `pnpm install --frozen-lockfile`. Supply the **direct** connection string as a temporary secret named `NEON_DEMO_DIRECT_URL` in the migration shell. Verify the project, branch and database in Neon before running:

   ```sh
   DATABASE_URL="${NEON_DEMO_DIRECT_URL:?Set the direct demo URL first}" pnpm --filter @coredesk/db db:migrate
   ```

   The guard prevents fallback to the developer database. Confirm migrations completed, including the booking exclusion constraints that require `btree_gist`. Never run the test reset against a shared database.
3. Create a separate personal Vercel project for CoreDesk using the reviewed revision, not the portfolio repository. Use the [monorepo settings](https://vercel.com/docs/monorepos): Next.js, root `apps/starter`, include source outside the root, Node 24, the repository's pinned pnpm version and `pnpm build` from the app directory. Protect the preview before adding data. Do not attach demo credentials to untrusted pull requests.
4. Set these server-only variables on the CoreDesk deployment, then redeploy. Use a stable HTTPS origin and a separate database and secret for each environment. Never commit values or use a `NEXT_PUBLIC_` prefix.

   | Variable             | Demo value                                                          |
   | -------------------- | ------------------------------------------------------------------- |
   | `DATABASE_URL`       | Neon **pooled** TLS connection string                               |
   | `BETTER_AUTH_URL`    | Exact CoreDesk origin, not the portfolio URL or a localhost address |
   | `BETTER_AUTH_SECRET` | New random value, e.g. generated with `openssl rand -hex 32`        |

## Check before sharing

- Create a fictional organization, choose Inventory + POS, receive stock, make a sale and verify its stock movement. Sign out and back in. Check a restricted role cannot open an unauthorized page or approve its own request.
- Do not rely on local-disk uploads in serverless hosting. Configure and test durable S3-compatible storage before demonstrating attachments. Without an email provider, email content goes to server logs; avoid sensitive data and restrict log access.
- [The production schedule](../apps/starter/vercel.json) runs once daily in the 00:00 UTC hour. Set a separate random `CRON_SECRET` for production and for the protected staging preview. Verify an unauthenticated request to `/api/cron/daily` returns 401 and an authenticated request returns 200 with no failures. The authenticated request executes real work, not a dry run. Preview deployments need manual checks; do not add another membership schedule.
- Keep the preview private until sign-up access, demo resets, rate limits and usage monitoring are reviewed. Only then add a demo link to the portfolio. If the demo fails, remove the link and pause the demo; never point it at development data. See [deployment and recovery](manual/index.html#launch) before a real launch.

## Optional shared visitor sign-in

This mode is for a **public, fictional** workspace, not a real business. It is off by
default. The login shows an example address and decorative dots. The browser posts
an empty object to Better Auth, never a password. Each visit gets a separate one-hour
session for one shared, passwordless visitor identity. This adds a user and a
membership, **not** a credential or a new account per visit. Existing accounts are
not deleted. Public registration is disabled while the mode is on.

1. In the isolated demo database, create the owner through normal sign-up first.
   Use a public-safe name and email: business records can identify their authors.
   Do not configure an outbound email provider. Never point this at a customer's DB.
2. From the repository root, supply the demo database URL through your private shell
   environment and run the following once, replacing the example owner address:

   ```sh
   DATABASE_URL="${NEON_DEMO_DIRECT_URL:?Use the isolated demo database}" \
     pnpm --filter @coredesk/starter demo:prepare -- owner@example.test
   ```

   This creates **CoreDesk Demo** from scratch, not a copy of an existing business.
   It refuses to repurpose an existing visitor. Save the printed organization ID.
3. Sign in as the owner, select **CoreDesk Demo**, enable the desired modules and
   prepare fictional customers, items and stock there. Only this workspace is shared.
   Visitor edits, including deletions, persist for everyone. Personal views, permissions
   and assignments can differ from the owner's. Visitors cannot administer identities,
   change organizations, manage roles, send invoices or upload files.
4. Set the printed `COREDESK_DEMO_ORG_ID` on the **CoreDesk** production project only
   and redeploy. This changes the cookie namespace; sign back in using **Owner sign-in**
   at `/sign-in?owner=1` to maintain the demo. The owner still needs their password.
   A different membership, changed visitor role, attached login credential, changed
   workspace slug or configured Resend key prevents visitor access.
5. In a private window, verify **Sign in** goes to the demo dashboard, a fictional
   customer created by the owner appears, and signing out leaves the owner signed in.
   Check that `/sign-up` redirects and visitor account administration is unavailable.

To stop visitor access, remove the variable and redeploy. This restores normal
registration and login; it does not remove any data. To keep registration closed,
take the demo offline instead. No scheduled reset or cleanup of business records runs.

## Automatic references · upgrade from 0053

[0054](../packages/db/drizzle/0054_automatic_references.sql) is required before starting the new application. On an isolated copy, compare product and catalog labels before and after. Check `SELECT count(*) FROM item_claim WHERE item_id IS NULL` for quarantined legacy conflicts. Investigate any conflicts without reassigning labels. Old records receive no new human codes. Verify an empty SKU, a supplied SKU and an import on staging, then check the journal before production. Keep the schema when rolling the application back; dropping the counters or claims risks reissuing labels. See the [workflow and checks](design/2026-12-26-automatic-references.md).

## Integrations · upgrade from 0054

Apply [0055](../packages/db/drizzle/0055_integrations.sql) and [0056](../packages/db/drizzle/0056_coredesk_ai.sql) before serving this release. No existing events are replayed and no apps are enabled. Leave AI unconfigured unless testing with a dedicated business and sandbox key. Verify the [owner controls and usage limits](INTEGRATIONS.md#coredesk-ai) and disable scheduled briefs before rollback. Stage with separate test credentials or no destinations. Check an owner can issue, use and revoke a test key, and that a staff member cannot open the center. See [provider setup and API contracts](INTEGRATIONS.md). Revoke connections before rolling the app back: the queue trigger remains active even on older code. Check outstanding deliveries before restarting workers.

## Shared Contacts

Apply [0057](../packages/db/drizzle/0057_contacts_directory.sql) after 0056 and before serving this build. It adds an optional salutation and a directory link table with a guard. No records are automatically linked, moved or renumbered. Verify the journal, then use synthetic records to [check both roles and separate a test merge](manual/index.html#contacts). Check that a user without Buying cannot see a supplier-only record. To roll back the app, leave the additive schema in place. Older code shows the originals separately; retain the links and audit history.

## System & maintenance

Apply [0058](../packages/db/drizzle/0058_system_maintenance.sql) after 0057 **before serving this build**. Plan for trigger installation locks on operational tables. Existing businesses start unpaused. Verify 59/59 journal entries. In an isolated preview, [pause one synthetic business](manual/index.html#maintenance), check another can still transact, then resume and verify both audit entries. Run the authenticated daily check only against disposable data. Expect five recorded steps; no history is fabricated before the first run.

Before rolling the app back to a version without these controls, resume active windows and confirm no pauses remain. Keep the schema: older builds cannot manage these windows and may not skip paused jobs. Expiry uses the database clock even if the scheduler is unavailable. This business pause is not an infrastructure write freeze or a substitute for backup and restore.

## Read-only migration check

Select the intended project, branch and database first. In a private shell with that branch’s **direct** URL, run this separately for staging and production:

```sh
DATABASE_URL="${NEON_DEMO_DIRECT_URL:?Set the selected branch URL first}" pnpm --filter @coredesk/db db:verify
```

The [verifier](../packages/db/verify-migrations.mjs) reads the Drizzle journal in a read-only transaction. It does not use the development fallback, print the URL or apply SQL. An exact match exits zero. A clean 0047 database reports 48/59 with 0048–0058 pending on this release. Pending migrations, unexpected rows, checksum differences and connection failures all exit nonzero. For a mismatch, compare the original release and schema before proceeding; do not rewrite applied SQL or edit journal rows to force a pass. For pending migrations, follow the backup and rollout steps below and verify again afterward. A matching journal is not a schema comparison, restore test or proof of scheduler execution.

When rehearsing a Neon backup on standard PostgreSQL, the server may reject Neon’s `pg_attver` column settings. Keep the original dump intact. For an isolated restore only, exclude those specific settings from the pre-data SQL stream, restore data and post-data without filtering, and stop on any other error. Compare the schema and business totals before trusting the copy. See the [0053 rollout](design/VERIFICATION.md#database-rollout-through-0053).

## Production module recovery

Run `pnpm --filter @coredesk/tests run pilot:production` from the repository root with Docker or OrbStack running. This [local rehearsal](../tests/README.md#production-recovery-rehearsal) needs no hosted credentials. It is not a backup of a deployed business.

- **Before rollout:** take a recoverable backup, record the release revision and migration level, and confirm the intended database. Apply migrations through [0058](../packages/db/drizzle/0058_system_maintenance.sql) in order before serving this version. Check a Basic release and a managed order in an isolated preview.
- **To stop using advanced settings:** follow the [operator workflow](design/2026-12-25-production-workflows.md#current-workflow--pause-and-recover-production). Keep the schema and a build that understands existing cards, approvals, issues and holds. Do not roll back to a writer that treats held goods as accepted.
- **For suspected data loss:** stop writes and background deliveries, preserve the source and record the cutoff. Restore to a separate, isolated database with outbound integrations disabled. Compare migration history, orders, cards, material balances, receipts, stock movements, inspection decisions, costs, event IDs and delivery states at the same cutoff. Reconcile later transactions and external effects before switching traffic; never blindly replay deliveries.
- **Resume:** check site permissions and pending reviews, compare accepted stock and WIP with the production lead, then resume one writer and monitor the first posting and event delivery. If anything differs, keep writes paused and investigate. Do not use the disposable test reset on a shared database.
