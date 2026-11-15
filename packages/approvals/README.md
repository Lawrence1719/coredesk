# Approvals

One approvals engine for every document that needs a sign-off: purchase requests and orders, supplier bills, expenses, discounts. Each business sets its own rules, from "nothing needs approval" to several levels by amount, department and category.

## Rules

A rule says **when** (from an amount, for a department, for a category; blank means any) and **who, in order** (one step or up to five):

| Approver                | Who that is                    |
| ----------------------- | ------------------------------ |
| Anyone with a role      | An owner, or an admin or owner |
| A specific person       | That member                    |
| The requester's manager | From their staff record        |
| The department head     | Set per department in HR setup |

- With no matching rule, or approvals switched off in **Settings → Features**, a document is approved as soon as it's submitted.
- When several rules match, the most specific wins: department, then category, then the highest amount.
- When nobody fits a step (no manager on record, the head left), the owners decide, so nothing gets stuck.
- Nobody approves their own request, unless the business allows it; a business with a single owner can always approve its own.
- A request keeps the steps it was submitted with: editing a rule doesn't change requests already waiting.

Owners and admins edit rules at **Settings → Approval rules**. Everyone sees what's waiting on them at **Approvals**.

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

Decisions are append-only (a trigger refuses edits and deletes).

## Setup

`pnpm --filter @templates/db db:migrate` creates the approval tables. It needs Auth, Staff & HR (departments and managers), Business features, Business events and Notifications.
