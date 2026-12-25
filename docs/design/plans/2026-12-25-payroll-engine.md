# Payroll engine · implementation and verification

[Phase 3 design](../specs/2026-12-25-payroll-engine-design.md). Local checkout and disposable PostgreSQL only. Preserve earlier changes. No hosted writes.

1. Extend [payroll tests](../../../tests/integration/payroll-runs.test.ts) and [SQL checks](../../../tests/integration/payroll-rules.sql) first. Exercise stale submissions, role boundaries, deductions, overlap and net posting.
2. Add the next migration beside [0043](../../../packages/db/drizzle/0043_payroll_runs.sql) and update the typed schema. Preserve old snapshots and protect new ones.
3. Extend [payroll calculations](../../../packages/hr/src/payroll.ts) and [review](../../../packages/hr/src/payroll-runs.ts) with frequency, adjustments and net totals. Test cross-week overtime and February.
4. Extend the existing manager-only actions, payroll screen and download. Check a printable slip, desktop and mobile, using fictitious records.
5. Run the focused tests first, then the full local suite, type checks, lint, build and manual packaging. Document deployment sequence; do not deploy.
