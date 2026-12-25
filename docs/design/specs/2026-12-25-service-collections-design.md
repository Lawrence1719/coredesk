# Phase 4 · Service collections

[Overview D1, D6, D8–10, D15](../OVERVIEW.md) · [Integration audit](../2026-12-25-integration-audit.md)

## Problem and goal

[Bookings](../../../packages/bookings/src/service.ts) treats finishing a priced personal visit as payment. [Memberships](../../../packages/memberships/src/service.ts) has full payment, free or invoice but no part payment. Record only received money, with an actionable balance and no mandatory invoice module.

## Decisions and design

- D1 · Approved direction: support unpaid, partial and fully paid services. Completion freezes price and currency. Proposed default: no payment on completion. A company visit still uses its draft invoice.
- D2 · Proposed: Collect later opens an unpaid membership period without interrupting access. Keep explicit full desk payments, free and invoice options. No double collection on invoice-backed records. Retain existing payments without backfilling hypothetical debts.
- D3 · Use the append-only money ledger for receipts. Derive balance by tenant, source and record. Lock the source, check expected prior cents and enforce uniqueness at the database. Reject nonpositive, excess, currency-mismatched, unauthorized and disabled-module writes.
- D4 · Booking writers and membership sellers can record external payments using a shared confirmed form; readers see outstanding items and receipt history. No card processing, online gateway, automatic dunning, refunds or past-data repair.

## Done when

A completed visit posts nothing, two partial payments settle it once and a stale tab cannot post again. A deferred membership can be collected independently after renewal. Verify with SQL, integration and local desktop/mobile checks.
