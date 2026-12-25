# P5 · Machines, shift capacity and maintenance

[Production design, D1–D3 and R6](../specs/2026-12-25-production-expansion-design.md) · [Operator workflow](../2026-12-25-production-workflows.md)

1. **Opt-in.** Pin machine scheduling on new routed orders only. Keep existing card behavior, assignments, time and stock ledgers. Setup managers register a machine at one station and site. Schedulers publish dated shifts and reserve one machine at a time per card.
2. **Finite capacity.** Test two concurrent planners, partial shifts, setup plus recipe run time, wrong site/station, an unfinished predecessor and a late due date. Preview the earliest feasible finish across compatible machines; do not book on preview. Each machine is one capacity lane. Split across free intervals on the same machine. Require an explicit release to move a booking.
3. **Downtime.** Maintenance staff plan a dated service ticket once per machine and due time, or report a breakdown immediately. Interrupt affected work without a handoff, flag affected reservations, protect active work from silent reassignment and require a repair note. Clearance never resumes work. Do not generate inventory, attendance or payroll postings.
4. **Verification.** Exercise SQL refusals, independent accounts, stale or repeated commands, timers, exceptions and the role-aware map on disposable PostgreSQL. Inspect narrow and desktop layouts. Update the operator manual and verify normal production without scheduling. No hosted activation.
