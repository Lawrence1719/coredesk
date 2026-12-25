# P3 · Material control

[Design and acceptance criteria](../specs/2026-12-25-production-expansion-design.md) · [Business workflow](../2026-12-25-production-workflows.md)

1. Reproduce two orders taking the same inputs and the issue 12 → use 10 → return 2 scenario in disposable PostgreSQL. Test disabled/Basic behavior, site access, stale operations, rounding and SQL refusals.
2. Make control an independent switch pinned to new drafts. Add a location balance guard shared by all stock exits. A hold is not an issue. Release it explicitly or spend it with its order, in one transaction.
3. Track issued lots by stock movement. Allocate to output oldest first, including scrap. Return unused quantities to the same site at original cost. Keep an order open while it holds unused stock. Never rewrite historical batches or infer missing lots.
4. Provide an authorized work order editor, a Materials & WIP register and a dated planning preview. Do not treat expected receipts as pickable or trigger purchasing from the preview.
5. Verify scope, posting, approval and shop-floor regressions, narrow and wide screens. Update the manual and role map. No hosted activation.
