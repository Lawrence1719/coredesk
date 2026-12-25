# Phase 3 · General payroll

25 December 2026 · [Overview D8–10 and D15](../OVERVIEW.md) · [Integration audit](../2026-12-25-integration-audit.md)

## Problem and goal

The [existing report](../../../packages/hr/src/payroll.ts) calculates a Monday week. [Payment](../../../packages/db/drizzle/0043_payroll_runs.sql) posts gross earnings. The requested reusable engine needs period-specific earnings and deductions without applying one jurisdiction's rules to everyone.

## Decisions

- D1 · Approved direction: general payroll first, jurisdiction and banking integrations separate. No statutory rates or bank transfers. Manual amounts must be supplied by the business.
- D2 · Proposed defaults: weekly remains the default; semi-monthly means 1–15 and 16–month end. Divide annual salary by 52, 24 or 12; prorate by scheduled days in that period. Keep overtime weekly, counting earlier hours in the same week toward the threshold but never paying them twice.
- D3 · Preserve two-manager approval, locked snapshots and one net outflow per currency on payment. Reject overlapping live periods. No retrospective changes to existing paid weeks.
- D4 · Proposed: managers edit named, fixed currency amounts per employee and period. Allowances and bonuses increase gross; withholding, employee contributions and other deductions reduce net. Do not silently convert currencies or pay negative amounts.

## Design and acceptance

1. Store draft adjustments by business, period, frequency and employee. HR management access only. Validate and freeze the breakdown with attendance, leave and rates. Block stale edits and return changed submissions for review.
2. PostgreSQL guards dates, overlaps, arithmetic, role and state. Derive balanced approval and settlement entries from locked snapshots. No second cash entry. Deductions remain liabilities, not assumed remittances.
3. HR → Payroll shows periods, breakdown, holds, net totals, review, export and approved/paid individual printable payslips. Keep private wage details out of shared audit and inbox.
4. Done when a second manager can approve adjusted pay, a retry cannot double-post, old weekly cases still pass and a member cannot download a slip.

Confirm with the employer before operational rollout: pay calendar, salary proration, statutory amounts, remittance process and local payslip requirements.
