# Module installer · verification plan

Use the [design](../specs/2026-12-24-module-installer-design.md), existing checkout and disposable local databases only.

1. Extend the integration tests with organization isolation, permission checks, concurrent replacement, non-module settings preservation and a shift opened after preview. Run the targeted Vitest file before and after implementing the feature service and actions.
2. Extend the existing pilot runner to check generated artifacts, not source in the parent checkout. Exercise the pair as well as the two singles; assert missing tables and no overwrites. Use the same stock connector as the starter.
3. Keep Desk D. Move preset selection out of the Features policy form. Verify the selection and review steps on desktop and mobile, then reload and check navigation.
4. Run lint, type checks, the full suite, isolated workflows and starter build. Record results and deployment boundaries in the verification log. No deployment.
