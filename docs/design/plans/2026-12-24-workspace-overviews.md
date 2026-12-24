# Personal workspace overviews · test plan

[Design](../specs/2026-12-24-workspace-overviews-design.md) · disposable PostgreSQL only.

1. Test two sites, separate readers and operators, disabled and revoked access, independent workspace preferences, invalid input, stale membership, range override and reset.
2. Add the membership-keyed preference table. Bind reads and writes to the authenticated active membership and authorized module; reuse site-filtered services and comparisons.
3. Check both rails, editor order and visibility, save, reload, reset, date selection, mobile and desktop layouts and direct work links.
4. Run the migration from scratch, integration suite, lint, type checks, build and isolated retail workflows. Record checks and rollout notes.
