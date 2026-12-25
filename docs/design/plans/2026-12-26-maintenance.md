# System & maintenance delivery · 26 December 2026

[Decisions](../specs/2026-12-26-maintenance-design.md)

1. D4: exercise owner attribution, cross-business writes, stale changes, automatic timeout and audit in disposable PostgreSQL. Done when direct writes cannot bypass an active pause and another business can still transact.
2. D2/D5: instrument daily phases and filter paused businesses at dispatch. Done when missing, interrupted and completed runs remain distinct and queued work survives a pause.
3. D1/D3: owner-only query, sidebar link, confirmation and staff notice. Done when role and business switches are covered and checks never repair or expose unauthorized records.
4. Verify clean migration, repeat startup, business workflows, phone and desktop behavior. Update the manual, verification matrix and release notes. No hosted changes in this iteration.
