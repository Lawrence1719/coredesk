# CoreDesk AI · 26 December 2026

[Overview D19–21](../OVERVIEW.md) · [Test plan](../plans/2026-12-26-coredesk-ai.md)

The [dashboard](../../../apps/starter/src/config/dashboard.ts) already has scoped measures, but comparing them and preparing a follow-up requires switching workspaces. The owner needs to choose what crosses the business boundary before anyone can ask a provider for help.

| Decision     | Design                                                                                                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 Requested | One optional integration per organization, not a separate assistant with wider permissions.                                                                                                   |
| D2 Proposed  | Bind an operator-provisioned provider and model to the business. Keep keys and endpoints out of user input. Default off.                                                                      |
| D3 Proposed  | Intersect owner grants, current roles, effective modules and authorized pages. Reuse site and personal filters. Send numeric evidence only plus the user's question.                          |
| D4 Proposed  | Lock settings before accepting usage. Charge a configured allowance per attempt against two monthly UTC limits, including uncertain failures. Record metadata, not interactive conversations. |
| D5 Proposed  | Use fixed source links. Return plain text; only an explicit human save through existing task permissions creates a task. Never give providers tools.                                          |
| D6 Proposed  | Optional daily or low-stock brief for the scheduling owner, once per UTC day. Check current ownership and sources before generating and displaying.                                           |

PostgreSQL guards the grant, membership, usage and scheduling boundaries. Like other modules the server authenticates the actor (shared application DB role). The worker uses the same subject and limits. Owners review usage and can switch off future requests. No existing grant enables AI; provider outages must not block core workflows.
