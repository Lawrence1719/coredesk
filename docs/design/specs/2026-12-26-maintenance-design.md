# System & maintenance · 26 December 2026

[Overview](../OVERVIEW.md) · [Delivery plan](../plans/2026-12-26-maintenance.md)

The [daily route](../../../apps/starter/src/app/api/cron/daily/route.ts) previously ran five tasks without recording when it finished. Owners can already recover specific failures in Events and Integrations. They need to distinguish scheduler availability from a business-specific problem and pause new work during an investigation without shutting down another business.

- D1 · Implemented locally: owner-only Settings → System & maintenance, not a module or a platform console. No infrastructure credentials, other businesses’ activity, destructive repairs or restore controls.
- D2 · Implemented locally: store the latest scheduler start, completion and outcome per step without any organization, record, error text or totals. Show never observed, running, interrupted, late and failed states. Report tenant delivery problems separately. A finished sweep does not imply every delivery succeeded.
- D3 · Implemented locally: read-only checks of the current business’s visible duplicate contacts, unowned item codes, missing code claims and reference gaps. Reuse existing directories and logs; no automatic changes.
- D4 · Implemented locally: owner confirms business, team-facing reason and a bounded window. Serialize transitions against operational writes, including stale and public requests. Recheck the expected business, current role and revision; audit in the same transaction. Expiry uses database time and does not need the scheduler. Keep sign-in, security, settings, notifications and recovery accessible. Do not cancel running timers or work already claimed.
- D5 · Implemented locally: skip paused businesses before scheduled work or automatic dispatch, not after consuming a retry. Leave queued work under its existing eligibility and retry rules. No global pause, manual cron trigger or replay-all action.
