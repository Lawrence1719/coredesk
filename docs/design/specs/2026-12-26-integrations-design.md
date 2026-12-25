# Organization integrations — design

26 December 2026 · [Overview D19–21](../OVERVIEW.md) · [Plan](../plans/2026-12-26-integrations.md)

## Problem and goal

The [existing outbox](../../../packages/events/README.md) connects internal modules. The [Settings menu](../../../apps/starter/src/config/nav.ts) exposes internal logs, not which external apps have access. The requested Connected Apps screen should let an owner grant narrow access, see actual activity and stop access without affecting another business.

## Decisions and boundaries

| ID  | Choice                                                                                                    | Why                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| D1  | Requested: Settings → Integrations, per organization                                                      | One business may have multiple locations. This is not an extra module or a personal setting.       |
| D2  | Proposed: owners manage external access, separate from audit readers                                      | A connection exports data across the organization, not just a user's assigned sites.               |
| D3  | Proposed: additive tables, no credentials enabled at upgrade                                              | Existing event subscribers and standalone packages must keep working. Test on disposable Postgres. |
| D4  | Proposed: issue bearer keys once; keep provider secrets and approved destinations in server configuration | No raw secret in list results, history, URL parameters or the browser bundle.                      |
| D5  | Proposed: outbound notifications only for explicitly selected event types; no replay on enrollment        | Do not leak unrelated business records or silently authorize new data.                             |

## Design and rules

Store the app's organization, name, kind, target alias, immutable scope, credential digest and lifecycle. Link delivery state to the app and source event in the same tenant. Guard reparenting, reactivation and mismatched events in PostgreSQL. Keep identity checks in the existing server session and membership model: CoreDesk uses a shared database role, not per-user database logins. Persist administrative changes and audit snapshots together. Recheck module availability before exporting; credentials never imply permission to approve, post money or move stock.

| Who          | Workflow                                                   | Result                                                             |
| ------------ | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| Owner        | Select a provider, name the app, review access and confirm | Enabled connection in this business only; copy any new key once    |
| External app | Read selected events using a bearer key                    | Bounded, ordered results with stable IDs                           |
| Worker       | Claim pending outbound work, deliver, record outcome       | Retry temporary failures without replaying successful destinations |
| Owner        | Check activity, retry a failed delivery or revoke          | A revoked app cannot be reopened, even with an old browser tab     |

Provider accounts and external sends require the operator's configuration. Never send real business data during testing. A successful dispatch means the receiver accepted it, not that a payment was settled or an order fulfilled.

## Testing and completion

Test SQL guards, owner and tenant boundaries, key disclosure, disabled modules, retries, concurrent workers and revoked credentials. Verify desktop and mobile, including keyboard operation. Done when a new owner can connect an app, observe a real transaction through the scoped API, inspect activity and revoke access without affecting existing workflows.
