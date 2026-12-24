# Who can do what, where, and with whose approval?

Draft · 2026-12-23 · Stages 1–3 of the [ERP foundation plan](../OVERVIEW.md) · Planning only

**Goal:** A shop can give a cashier one register and a supervisor refund authority for that outlet without enabling HR, CRM or Accounting. A person can also work in the stockroom without gaining the right to correct stock at every location.

## Baseline and decisions

These proposals detail D8–D10 in the overview. R1–R3 are local to this specification.

At `0f3230c`, the [role catalog](../../../packages/auth/src/catalog.ts) contains three built-ins and five editable presets. [Role assignment](../../../packages/auth/src/role-hooks.ts) already understands multiple roles. The existing Member has operational grants, the Manager preset can edit approval rules, and the Warehouse preset can adjust stock. They are not the restricted profiles below.

The [approval engine](../../../packages/approvals/src/index.ts) supports sequential decisions. Its role selector currently resolves Owner or Admin/Owner, not arbitrary job roles. A requester's HR manager is a reporting relationship, not the Manager preset. [Refunds](../../../apps/starter/src/app/actions/pos.ts) and [stock counts](../../../apps/starter/src/app/actions/inventory.ts) currently check permissions directly. Request-only access and scoped approval are proposed changes.

| Decision       | Proposed approach                                                                                                                                                  | Why                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| R1 · Access    | Keep organization administration separate from day-to-day job assignments. Scope each assignment to the organization or selected branches, locations or registers. | Someone can be a cashier downtown and a supervisor uptown without combining the two sets of privileges everywhere. |
| R2 · Approvals | Distinguish requesting, deciding, executing, reading history and editing policy. A rule may name a job role or person without HR.                                  | An approver does not need settings access, and creating a rule does not make someone an approver.                  |
| R3 · Adoption  | Offer editable presets for active modules, not compulsory positions. Keep existing grants and policies until an owner reviews the change.                          | Switching configurations should not quietly promote staff or break a running business.                             |

## Starter roles for new setups

These are proposed defaults, not newly created accounts or changes to existing organizations. A shop can start with just an owner and a cashier. A role alone never bypasses a required approval.

| Role                           | Day-to-day access                                                                                             | Limits and approval duties                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Owner                          | Configure modules, manage access and policy, review audit history, operate enabled modules.                   | Can be the designated reviewer of another person's request. No implicit bypass of a two-person rule.                   |
| Admin                          | Invite staff, assign permitted roles, configure business settings.                                            | No ownership transfer, billing changes or organization deletion. Operational approvals require an explicit assignment. |
| Member                         | Basic account access and personal requests in the proposed restricted profile.                                | Do not stack today's broad Member grants onto a narrow job role. No business actions until assigned.                   |
| Cashier                        | Open and close own shift, sell, accept payment, reprint own receipts, request refund or exceptional discount. | Assigned registers only. No independent refund, cost access, stock adjustment or rule changes.                         |
| Shift Supervisor **(new)**     | Review outlet transactions; approve or reject assigned refunds and discount exceptions.                       | Assigned outlet only. Cannot set thresholds, approve own requests or adjust inventory.                                 |
| Warehouse / Stock Clerk        | Receive, transfer between authorized locations, enter counts and request corrections.                         | Cannot post count variances directly, approve own work, sell or move cash.                                             |
| Inventory Controller **(new)** | Review count variances, investigate movement history, approve assigned corrections and write-offs.            | Assigned locations only. No till or access administration.                                                             |
| Manager                        | View operations, manage catalog and registers, review escalated requests when named.                          | Assigned branches only. No role or approval-policy editing through this job alone.                                     |
| Accountant                     | Reconcile receipts, refunds and balances; review authorized finance records.                                  | No till operation or stock changes. Payment release is a separate grant, not implied by this preset.                   |
| Viewer                         | Read selected reports and operational records.                                                                | No write, decision, export or sensitive-cost access by default.                                                        |

**Small teams:** combine jobs where needed. A cashier who is also a supervisor cannot review their own refund under a two-person policy. For a solo shop, offer direct execution for explicitly selected permitted actions instead of pretending a second person approved them. Show the difference in the audit trail. The current [sole-owner exception](../../../packages/approvals/README.md) must be reviewed before enabling strict separation.

**Module selection:** POS alone offers Cashier and Shift Supervisor; Inventory alone offers Stock Clerk and Inventory Controller. Combined installations offer both sets. Owner, Admin and basic account access never require HR. Other modules can contribute jobs such as Buyer, Sales Representative or HR Officer without changing the authorization model.

## Example policies, editable per organization

| Action                                 | Requester   | Decision                                                                                    | Effect                                                                                                    |
| -------------------------------------- | ----------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Ordinary sale within configured limits | Cashier     | Direct if permitted                                                                         | Record the sale and tender; issue tracked stock only when applicable.                                     |
| Refund with optional restock           | Cashier     | Shift Supervisor for that outlet; optionally escalate above a configured amount to Manager. | Keep money and stock unchanged until authorized; apply the approved refund once at an eligible open till. |
| Discount above cashier limit           | Cashier     | Shift Supervisor                                                                            | Authorize only the reviewed cart and discount. A price, item or discount change invalidates it.           |
| Count matches recorded quantity        | Stock Clerk | Direct if permitted                                                                         | Record count evidence; no adjustment.                                                                     |
| Count variance or write-off            | Stock Clerk | Inventory Controller for that location                                                      | Post one linked adjustment only if stock is still at the reviewed version; otherwise request a recount.   |

For a two-person shop, the owner can replace the supervisor or controller in a rule. No fixed amount, title or approval chain is universal.

## Enforcement and data

1. **Assignment:** keep organization, person, stable role ID and scope together. Check each requested action against a single matching grant and scope, not separately merged lists. A transfer needs authority at both endpoints. A till sale may issue its linked stock through checkout, not through a general manual adjustment grant.
2. **Request:** store the organization, action, exact document version, scope, requester, reason, reviewed values, policy version and ordered steps. Keep stable role references across renames. A direct action still requires permission. Missing approvers or invalid policy configuration must not turn a required review into direct execution.
3. **Decision:** resolve current membership, scope, decision permission and eligibility for the pending step on the server. Preserve the submitted rule snapshot. Reject self-review under strict policy even across roles. If a reviewer leaves, route to an eligible alternate or hold for audited reassignment. Require a rejection reason.
4. **Execution:** the owning module rechecks activation, scope, approved version, remaining refundable quantity, drawer or stock state and applicable permissions. Its database write path locks the relevant records, validates the authorization and records the effect once. A cashier may complete an approved refund only against that request; it grants no general refund right. Approval alone is not proof of payout.
5. **Integrity:** use organization-scoped relationships, one decision per step, one execution per request and append-only decision history. Reject direct writes that skip a required approval. Revocation takes effect on the next request, including stale tabs and queued work. Affected pending actions must be resolved or explicitly cancelled before disabling a module.

## Administrator and staff experience

- **Setup → Team:** choose an editable job preset or create a custom role, select its scope, preview effective permissions and invite the person. Show added and removed access before saving. Do not allow a user to delegate broader rights or locations than they hold.
- **Setup → Approval rules:** select action, conditions and ordered reviewers. Preview an example and flag missing eligible reviewers or an HR-dependent rule when HR is off. Prevent deletion of a referenced role until reassigned.
- **Approvals:** separate “Needs my decision” from “My requests.” Show only relevant records, reason, amount or quantity, location, status and history. An approver does not get access to the entire business inbox.
- **At the till or stock count:** show pending, rejected with reason, approved awaiting completion, completed and stale states. If state changes during review, explain what must be resubmitted. Never show a completed refund receipt while awaiting approval.

## Acceptance checks for the pilot

Extend the existing [role tests](../../../tests/integration/custom-roles.test.ts), [approval tests](../../../tests/integration/foundations.test.ts) and [POS tests](../../../tests/integration/pos.test.ts) with synthetic organizations. These are planned checks, not passing results.

| Case                   | Expected outcome                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POS only, HR off       | A cashier requests a refund. An assigned supervisor can decide it, but cannot edit the rule. No warehouse setup is needed.                                          |
| Inventory only         | A clerk records a discrepancy. Rejection leaves on-hand unchanged; approval of a fresh count posts exactly once.                                                    |
| Combined shop          | A ₱100 return on a ₱300 sale leaves ₱300 and 7 units pending. After approval and completion, the drawer holds ₱200 and stock is 8. A retry changes neither.         |
| Two roles, two outlets | A supervisor at A who is a cashier at B cannot approve at B, approve their own request at A, or read another organization's inbox.                                  |
| Changed data or access | Editing a reviewed cart, a competing refund, a new stock movement or a revoked grant blocks stale execution. A direct command cannot bypass review.                 |
| Configuration change   | Adding a module does not grant new powers silently. Existing organizations retain their reviewed access; a role rename preserves assignments and policy references. |

**Later:** parallel approvals, time-limited delegation and automated escalation. The first pilot uses direct actions and sequential review. Before rollout, the business owner chooses which actions require review, who covers absences, and which existing grants should change.
