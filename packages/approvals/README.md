# Approvals

The shared approval engine handles purchase requests and orders, supplier bills, expenses, POS refunds and stock count variances. Discounts are a registered rule type, but the starter till enforces discount limits rather than submitting a discount request. Leave and payroll have separate HR review flows. Each business sets its own rules, from "nothing needs approval" to several levels by amount, department and category.

## Rules

A rule says **when** (from an amount, for a department, for a category; blank means any) and **who, in order** (one step or up to five):

| Approver                | Who that is                    |
| ----------------------- | ------------------------------ |
| Anyone with a role      | An owner, or an admin or owner |
| A specific person       | That member                    |
| The requester's manager | From their staff record        |
| The department head     | Set per department in HR setup |

- With no matching rule, or approvals switched off in **Settings → Features**, ordinary documents such as expenses are approved on submission. Retail request-only access does not grant permission to post directly.
- When several rules match, the most specific wins: department, then category, then the highest amount.
- When nobody fits an ordinary step (no manager on record, the head left), eligible owners can decide. **Assigned site reviewer** for a retail action requires the matching site assignment; ownership alone does not qualify.
- Nobody approves their own request, unless the business explicitly allows it. This includes sole owners. Without another eligible reviewer, the request stays pending. A matching rule missing its steps blocks submission.
- A request keeps the steps it was submitted with: editing a rule doesn't change requests already waiting.

Owners and admins edit rules at **Settings → Approval rules**. Everyone sees what's waiting on them at **Approvals**.

For retail requests, **approval does not move cash or stock**. An authorized operator must complete the approved item. See [Site access](../../docs/manual/index.html#sites) and [Refunds and counts](../../docs/manual/index.html#refunds).

## Using it from a module

```ts
import { submitForApproval } from "@templates/approvals"

await db.transaction(async (tx) => {
  const doc = await createThing(tx, input)
  const r = await submitForApproval(
    ctx,
    {
      docType: "expense",
      docId: doc.id,
      title,
      link: `/expenses/${doc.id}`,
      amountCents,
      currency,
      departmentId,
      category,
    },
    tx,
  )
  if (r.status === "approved") await goAhead(tx, doc) // no rule, or approvals off
})

// Later, when the last approver decides, `approval.decided` is emitted.
// Subscribe to it to carry on (see @templates/events).
```

- `decide(ctx, requestId, { approved, note })`: row-locked, one decision per step (unique in SQL), a reason is required to reject.
- `cancelApproval(orgId, docType, docId)`: withdraw when the document changes or is deleted.
- `inbox(ctx)`, `listRequests`, `approvalFor(orgId, docType, docId)` (with the trail and who can decide now).

Decisions are append-only (a trigger refuses edits and deletes). The database also checks the pending step, organization membership and the self-approval setting at decision insertion. The application resolves who is eligible for that step.

Settlement subscribers pass the event's request ID along with its document, result and actor. Under the document lock, `matchesDecision` checks the latest request, amount, currency and recorded decision before posting. A stale event has no effect. When the owning module is disabled, its requests are hidden and matching settlement deliveries fail for retry rather than posting. Review exhausted deliveries after reactivation.

## Setup

`pnpm --filter @templates/db db:migrate` creates the approval tables. It needs Auth, Staff & HR (departments and managers), Business features, Business events and Notifications.
