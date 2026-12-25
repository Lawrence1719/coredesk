# P7 · Production pilot and recovery

[Acceptance criteria](../specs/2026-12-25-production-expansion-design.md) · [Business workflow](../2026-12-25-production-workflows.md)

1. Onboard three synthetic organizations with the real setup actions. Basic must work without routes; Standard must retain an assigned card after returning to Basic; Advanced must retain independent review, material and inspection obligations.
2. Try stale actions after disabling Production. Check the records before and after re-enabling, including held quantities, stock and access. Never turn a hold into an ordinary receipt.
3. Rehearse a migration from 0047 with a released order. Complete it through the current service without retroactive factory requirements or invented historical estimates.
4. In disposable PostgreSQL, restore a backup into a different database. Compare persisted records including quantities, cost, event and retry keys. Continue an open hold and retry a receipt. Expect a single inventory movement and output event.
5. Exercise owner, operator, reviewer and site-restricted screens at desktop and mobile widths. Document operator steps, constraints and evidence. No hosted enrollment or production data.
