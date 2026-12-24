# Role-aware Desk · test plan

[Design](../specs/2026-12-24-role-dashboard-design.md) · disposable PostgreSQL only.

1. Reproduce staff report exposure via the export route. Exercise owner, cashier, stock clerk, approver, executor, revoked access and disabled modules with real auth, sales, movements and requests.
2. Share the shell permission projection, add row filters to period counts, and share metric selection with CSV. Verify disabled or inaccessible sources, comparisons and blank states.
3. Add live queues and links to Desk D. Check desktop and phone using synthetic data; exercise navigation, range switching and download.
4. Run the integration suite, typecheck, lint and production build. Record evidence and remaining rollout work.
