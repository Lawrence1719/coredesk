# Guided business setup · test plan

Use disposable PostgreSQL and the approved [setup design](../specs/2026-12-24-business-setup-design.md).

1. Add integration cases for selection, owner checks, preservation, real retail records, stale inputs and business isolation. Run the focused Vitest file before and after implementation.
2. Extend the existing settings merge and transaction helpers. Resolve live steps from the effective module catalog and bind mutations to the authenticated tenant. Test that a generic patch cannot forge progress.
3. Extend Desk D module selection with a setup entry, server-render the plan and provide inline forms and resumable review steps. Verify desktop and mobile on a production build.
4. Check lint, types, full suite, generated service workflows and document the evidence and limits.
