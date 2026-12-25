# Production · foundation and shop floor

[Specification](../specs/2026-12-25-production-expansion-design.md) · [Business workflow](../2026-12-25-production-workflows.md)

Goal: opt-in, sequential shop-floor work without changing the Basic stock writer.
Use the current Next.js host, shared approval inbox and PostgreSQL. Test only on disposable local databases.

1. Add failing integration examples for independent review, draft edits, site isolation, replay and the six-unit handoff. Run against a clean schema.
2. Add migration 0048 and journal entry. Pin the policy and station route on new drafts; keep prior orders on Basic. Protect time and quantity evidence and terminal transitions. Test direct SQL refusals.
3. Extend permissions, approval routing and transaction services. Serialize against the order before card changes. Verify that output cannot exceed the last step and that a timer cannot be duplicated.
4. Expose setup, dispatch and assigned work through the existing sidebar. Check desktop and narrow screens, including blocked states.
5. Update the role map, manual and integration audit. Run lint, typecheck and regression tests. Do not activate any business or modify hosted data.

Release review is explicitly opt-in for all new drafts, off by default. No inspection, payroll, scheduling or financial policy is activated by these presets.
