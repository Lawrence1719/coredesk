# CoreDesk Production · From demand to finished goods

**25–26 December 2026 · Foundation, job cards, material control, final inspection, machine scheduling and performance reporting implemented locally. Future factory processes are marked separately.**

A work order answers **what should we make?** A job card answers **who does the next operation, where and when?** A stock movement answers **what actually entered or left a location?** Completing a card must never create a second stock movement.

[Current Production manual](../manual/index.html#production) · [Architecture and decisions](specs/2026-12-25-production-expansion-design.md) · [Current integration audit](2026-12-25-integration-audit.md)

## What changes for each business?

In **Production → Production setup**, choose a starting preset, adjust the switches and save. This does not grant permissions. Work orders created before this change stay on Basic. Changes affect new drafts, including drafts from other modules, not existing work.

| Starting point  | Job cards | Release review | When to use it                                                       |
| --------------- | --------- | -------------- | -------------------------------------------------------------------- |
| Basic (default) | Off       | Off            | A baker records batches directly on the work order.                  |
| Standard        | On        | Off            | Operators pass work between stations.                                |
| Advanced        | On        | On             | A separate reviewer checks every draft before a planner releases it. |

A business can use review alone. Cards and release review are independent of general approval rules. **Track materials & WIP** is a separate opt-in for any preset. It stays as selected when changing presets. Advanced does not enable inspection, machine scheduling or payroll.

## Current workflow · ten brackets without final inspection

| Who and where                                    | Action                                                                                                                        | What changes and who goes next                                                                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manager · Recipes and Production setup           | Save the operations Cut → Drill. Select the location, add workstations, assign a station per operation and publish the route. | New drafts use that version. If a draft has no route, publish for the exact recipe version and location, then apply it on the draft.                          |
| Planner · Work orders                            | Check the quantity, site, materials and route. Send for review if required.                                                   | The draft waits for an eligible reviewer at that location other than the requester. No reviewer? Arrange access; do not bypass the check.                     |
| Reviewer · Approvals                             | Check the plan. Approve, or reject with a reason.                                                                             | The planner still needs to release. Changing the draft or applying another route invalidates the decision. Correct a rejected plan and request review again.  |
| Planner and dispatcher · Work orders → Job cards | Release, check any shortage request and assign an operator for each step.                                                     | One card per operation. No stock is added. In manual mode, issue inputs from the order before use.                                                            |
| Cutter · My job cards                            | Start, pause for breaks, resume and hand off six.                                                                             | Drilling has six available, not ten. A handoff stops the timer. Only one active timer per operator per business is allowed.                                   |
| Driller · My job cards                           | Hand off six.                                                                                                                 | Seven is refused. Six are ready to report. Finished stock is still zero.                                                                                      |
| Authorized reporter · Work orders                | Report six good units.                                                                                                        | Inventory receives six. Automatic consumption credits earlier issues. Four more good units are needed. Here the reporter uses recipe time. No pay is created. |

**Exceptions:** A dispatcher can recover a running timer after the operator loses access, then reassign. Scrap counts against the final handoff; replacement work starts at the first station. Pause running timers and reconcile all handoffs before closing early. Returning to Basic leaves outstanding cards and reviews in place. See the [operator guide](../manual/index.html#production) and the in-app **Workflow map → Production work orders** for the steps enabled for new drafts.

## Current workflow · reserve, issue and return

A storekeeper with issue rights can hold stock for a released order without posting a movement. Return rights are separate. Both require stock movement access at the order location. In **Production → Materials & WIP**, open the order by its number. The register shows tracked open work, not every draft.

| Step                                              | Shelf | Held for this order | Free | Unused material in production | Material assigned to output |
| ------------------------------------------------- | ----: | ------------------: | ---: | ----------------------------: | --------------------------: |
| Start with 12 blanks at $2 each                   |    12 |                   0 |   12 |                             0 |                          $0 |
| Reserve 10 for ten brackets                       |    12 |                  10 |    2 |                             0 |                          $0 |
| Manually issue 12 (including two spares)          |     0 |                   0 |    0 |                      12 · $24 |                          $0 |
| Report ten good brackets, no scrap                |     0 |                   0 |    0 |                        2 · $4 |                         $20 |
| Supervisor returns two against the original issue |     2 |                   0 |    2 |                             0 |                         $20 |
| Planner selects **Close order**                   |     2 |                   0 |    2 |                             0 |                         $20 |

**At the counter:** while ten are reserved, POS can sell two, not three. Other orders, job issues, shipments, transfers and stock corrections cannot spend the ten. If the shelf count falls below holds, reconcile the affected orders first. **Release hold** frees an unissued quantity; **Return unused** puts an issued quantity back. Never record both a return and a manual receipt for the same units.

**At dispatch:** Sales confirmation does not reserve stock. In [Sales → Orders](../manual/index.html#orders), the dispatcher checks free stock for the saved order. With twelve blanks on the shelf and ten held for the workshop, a sale for three is one short. Ship all three from another authorized site or arrange replenishment, then refresh. The planner still owns the original hold. See the [worked dispatch handoff](2026-12-26-sales-dispatch.md).

**At the bench:** automatic reporting spends the order’s holds and issues only what is missing. Manual issues may be made in advance. Reports consume the oldest issue first, including inputs for scrap. The original issue determines the value returned. Closing requires zero WIP and zero holds. Switching tracking off affects only future drafts. Resolve commitments before disabling either module.

**At the planning desk:** filter **Due-date planning** by the latest date to consider. It includes all open dated orders at authorized sites, including untracked orders and drafts. Two orders needing ten each at the same site with twelve available leave eight short, not zero. Holds cover only their own demand. Only dated, outstanding approved/sent/part-received purchase quantities and released or in-progress production due at the site count as expected. They cannot be picked yet. Draft output, undated deliveries and requisitions are not supply here. Short made parts expand using the current active subrecipe and its scrap allowance; actual order lines retain their copied requirements. Component need dates use the parent due date, not a machine schedule. Bought shortages use the preferred supplier’s lead time when known. Use **Planning** for business-wide requests and check existing coverage first.

## Current workflow · machine capacity and maintenance

**When to use it:** a workshop has fewer machines than orders. Turn on **Require machine bookings** for new orders in **Production setup**. This requires job cards, not release review, inspection or material tracking. Existing drafts keep their original plan. Managers, planners and technicians need Production read and the appropriate action rights, plus stock movement access at the site. Operators work from their assigned cards.

1. **Manager → planner.** Publish the Cut → Drill route for the factory. In **Machines & maintenance**, add Cutter 1 at the Cut station with five setup minutes. The planner publishes shifts of 08:00–08:20 and 09:00–12:00 UTC, leaving a break. Each machine takes one card at a time.
2. **Planner → dispatcher.** Release three brackets. Cut takes ten minutes per bracket. In **Schedule**, the earliest finish is 09:15: five setup minutes plus thirty run minutes split across both shifts on one machine. No capacity is reserved until **Book time**. Confirm Cut, then schedule Drill at or after 09:15. If no eligible machine fits, check the station, add shifts or resolve service. If the UTC finish date is late, discuss the due date rather than double-booking.
3. **Dispatcher → operator.** Assign the card. The operator starts during the booking, hands off completed units or pauses before the break, then refreshes and resumes during the next window. A booking alone does not count as work, a quantity handoff or a stock movement.
4. **Maintenance → planner.** A belt breaks during Cut. Choose **Report breakdown** and give the fault. The timer stops, earlier handoffs remain, and affected Cut and Drill bookings are released. The planner can use another eligible machine. After the repair, record the test result with **Clear service**. Check **Service history** and rebook any unfinished cards still flagged. Operators must restart explicitly.

**Planned work:** use **Plan service** with the dates, times and purpose. A repeated submission for the same machine and due time does not create another ticket. Pause running work before scheduling a conflicting future service. An overdue ticket blocks the machine until cleared. For a priority change, pause the work and **Release time** with a reason; rebook that step and the later ones. Use **Refresh** before committing a changed suggestion. All windows are displayed in UTC. No payroll, attendance or stock adjustment follows a machine event.

## Current workflow · inspection and rework

In **Production setup**, turn on **Require final inspection** and save a measurable standard. This enables material tracking, not job cards or release review. The standard applies to all new drafts; changing it will not release older batches. Each location needs Production read and stock movement access for participants, plus the appropriate action: report, inspect, work on repairs, dispose or receive. One person can hold multiple permissions. The reporter and the operator who submits a repair cannot inspect that output.

Open **Production → Quality control** to work on remaining quantities. Use the order number, site and batch to identify the goods. If a decision changed while you were working, refresh before trying again. Open the order for **Quality history**, including settled decisions. Read the receipt and disposal values, not the sum of intermediate decisions. With everything reconciled, choose **Close order** or give a reason to **Finish early**.

**Example, not customer data:** a shop needs ten finished brackets. One bracket takes one blank. Cutting precedes drilling, then inspection. There are eight usable blanks at the workshop; two more are due. The example uses manual issue and a required final inspection.

```mermaid
flowchart TD
    A[Planner: check draft and recipe] --> B{Enough usable stock here?}
    B -->|No| C[Buyer or storekeeper: arrange supply]
    C -->|Receive or transfer once| B
    B -->|Yes| D[Planner: release and assign cards]
    D --> E[Storekeeper: issue blanks once]
    E --> F[Operators: cut then drill]
    F --> G[Inspector: check ten held units]
    G -->|Eight pass| H[Storekeeper: post eight to stock]
    G -->|One repairable| I[Operator: rework one]
    I -->|Reinspect| J[Inspector: pass one]
    J --> K[Storekeeper: post one to stock]
    G -->|One lost| L[Supervisor: authorize scrap]
    L --> M[Planner: arrange one replacement]
    M -->|New input and operations| N[Inspect and post one replacement]
    H --> O[Lead: reconcile ten accepted units]
    K --> O
    N --> O
```

**How to read this:** arrows show handoffs, not elapsed time. The three inspection branches account for different units of the same batch. A person performs each named action. CoreDesk performs the updates in the third column. For automatic consumption, skip manual issue and deduct only uncovered inputs at the production report.

| Stage and responsibility             | Person’s action                                                                                                                        | CoreDesk update and next handoff                                                                                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · Sales or planner                 | Confirm eligible customer demand, review a low-stock suggestion or create a manual draft. Check for an existing order first.           | Existing automation can draft work; it does not manufacture, ship or take payment. Retain the demand link.                                                                                               |
| 2 · Planner                          | Choose recipe version, quantity, location and due date. Check required materials and the route.                                        | Show eight available here and two incoming. Both may cover the plan, but only eight can be issued now.                                                                                                   |
| 3 · Buyer and storekeeper            | Check the existing order before requesting more. Receive the two accepted blanks into the correct location.                            | Purchasing handles its own approvals. Inventory adds two once. A request, approval or promised delivery adds zero. If Purchasing is off, arrange supply separately and use the authorized stock receipt. |
| 4 · Planner and supervisor           | Review the route and any release exception. Release once authorized.                                                                   | With cards enabled, create one cutting card and one drilling card. Release itself deducts nothing.                                                                                                       |
| 5 · Storekeeper                      | Issue ten blanks to this order.                                                                                                        | Inventory goes from ten to zero; the order now holds the value of ten blanks. A retry does not issue twenty.                                                                                             |
| 6 · Operators                        | Start, pause or finish each assigned card. Pass the cut quantity to drilling. Submit ten drilled units for inspection.                 | Record active labor and handoff quantities. Cutting and drilling do not each consume ten blanks. The production report accounts for the inputs once; ten units await inspection, zero are sellable.      |
| 7 · Inspector                        | Accept eight, send one for rework and reject one for disposal. Record measurements and reasons.                                        | Eight are eligible to receive. One remains in rework; one remains held until disposal is authorized. No inspection decision moves stock.                                                                 |
| 8 · Authorized receiver              | Post the eight accepted units at the destination.                                                                                      | Finished stock increases by eight. The remaining two cannot be sold.                                                                                                                                     |
| 9 · Operator, inspector and receiver | Repair one, log extra labor, reinspect it and post it after acceptance.                                                                | Finished stock becomes nine. The repaired unit keeps its original cost plus repair cost. No second blank is consumed unless separately issued.                                                           |
| 10 · Supervisor and planner          | Record disposal of the failed blank. Obtain one replacement blank, issue it, repeat the operations, inspect and post one good bracket. | Scrap is one. **Eleven** blanks consumed, **ten** finished, zero held. A replacement is new production; rework is not.                                                                                   |
| 11 · Lead and Finance                | Check quantities, unused materials, time and cost. Resolve exceptions before closing.                                                  | Close once. The dashboard reflects posted results on refresh. Sales must still dispatch the goods; making them does not invoice the customer or pay workers.                                             |

### Check the numbers

Assume each blank costs $4, regular labor totals $20 including the replacement, rework adds $2, and overhead is off. **$44 materials + $22 labor = $66** to explain. In the order history, if the rejected unit carries $4 material and $2 labor, $6 is recorded on disposal and $60 on receipts for ten accepted units. These are operational costs, not journal entries. WIP ends at $0. This is a reconciliation example, not a rule that every receipt costs $6 per unit. Do not rewrite the first eight receipts when later costs arrive.

## Current workflow · cost and time review

**Before the first output report**, choose the source of labor. This is a production costing decision, not payroll approval.

1. **Dispatcher → reviewer.** For approved card time, stop all timers and match handoffs. Example: six cut and four drilled is not ready for review. When both reach six, open **Production → Performance → View details → Review timer entries (UTC)**. Check the batch and request time review.
2. **Reviewer → reporter.** A person with time approval at the location who neither requested review nor ran any timer on this order decides in **Approvals**. Review blocks posting while pending. After approval, report six in total, including scrap, without entering labor. A new timer makes the earlier decision stale. If rejected, read the reason, then request review again or use fallback time.
3. **Reporter → inventory.** Approved time is charged from stopped seconds at each recipe operation’s hourly rate. The display rounds to minutes, not the charge. The next review covers only new intervals. Manual minutes or proportional recipe minutes are the alternative. A fallback report rules out later timer costing on this order because it has no timer boundary. Materials-only costing excludes labor in either case. Repair labor is recorded once on repair.
4. **Lead → finance.** Open **Performance** and select the release dates (inclusive, UTC), site, product, currency or order. The report covers each order’s lifetime, so opening WIP is zero. Net materials include unused returns at original value. Closing WIP includes unconsumed issues and unresolved quality balances. Check **total cost = accepted + loss + WIP**. In the example above, $66 − $60 − $6 − $0 = $0. Do not add repair labor a second time.
5. **Finance.** The release estimate uses planned input quantities, current component costs, recipe time and applicable overhead at release. Old orders without a snapshot do not use today’s prices. Scale the estimate to accepted units. Volume change is scaled minus original estimate. Cost variance is actual cost less WIP and scaled estimate. Ten accepted against ten planned leaves volume unchanged and $6 extra cost. Never combine currencies.
6. **HR.** With HR enabled and read access to HR and the production site, compare stopped and approved posted time with closed shifts for each linked employee. Overlapping attendance counts once. Missing links or no closed attendance show **Not available**. Investigate outside-shift work with the supervisor. This report cannot edit attendance, issue pay, post a journal or move cash.

**Interpret the ratios:** nine first passes out of eleven first inspections is 81.8%, not ten out of ten. Repairs do not erase a first failure. Efficiency is standard time earned by accepted output divided by stopped card time. Machine utilization divides stopped time inside bookings by elapsed booked time, excluding breaks and time after release of the booking. Missing inputs or zero denominators show **Not available**.

## Current workflow · pause and recover production

**Changing the preset is not the same as turning off Production.** For a simpler process on future orders, open **Production → Production setup**, select **Basic**, check the optional switches and save. This does not stop new orders. If the team must stop taking work, pause intake and check automatic replenishment and customer-order settings too.

1. **Planner:** List open work orders by number and location. Note pending approvals, card handoffs, issued materials, inspection holds and receipts. Stop running timers before a planned pause. Finish outstanding work first where possible.
2. **Owner:** If the whole module must stop, disable Production in **Settings → Modules**. The team cannot post output while it is off. Re-enable it to resume. Don't create replacement orders for work already recorded.
3. **Planner and operator:** Refresh, reopen the original order and read **Execution plan**. A draft waiting for independent approval still needs that decision. If one of two pieces was handed off, resume the assigned card for the remaining piece only. Check quantities already reported before posting.
4. **Inspector and receiver:** Check **Quality control**. A held batch is not stock, even if new orders no longer require inspection. Inspect the original batch and receive only passed units. Compare the receipt with Inventory before retrying after a connection problem.
5. **Production lead:** Compare the work order with **Performance** and stock movements. Review shortages in **Planning**: a low-stock notification processed while Production was off does not automatically run again. Check for an existing order before raising another.

**Worked check:** Start with four blanks at $4 each. Two brackets use two blanks and 20 minutes at $12/hour. During inspection, expect two blanks left, zero sellable brackets and $12 in work in progress. After both pass and are received, expect two sellable brackets, $12 accepted and $0 remaining in progress. If the figures differ, stop posting and trace the order, receipt and movement together.

[Local rehearsal results](VERIFICATION.md#production-pilot-and-recovery) · [Recovery runbook](../STAGING.md#production-module-recovery)

## What if the normal path breaks?

| Situation                              | Who acts next                                                                                                                          | Outcome                                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Basic bakery, no inspection**        | Baker reports eight good and two scrapped against ten loaves using 0.5 kg each.                                                        | Current behavior: use 5 kg, receive eight, plan 1 kg more for two replacements. Do not require a job card.                                                    |
| **Standard workshop, excess issue**    | Storekeeper issues twelve blanks, consumes ten, returns two unused against the issue.                                                  | Stock increases by two at original issue cost. The remaining ten belong to output. A second return is refused.                                                |
| **Machine fails mid-run**              | Maintenance reports the fault and clears it after testing; planner reschedules unfinished work.                                        | Keep finished quantities and earlier time, stop the timer, flag affected bookings. Do not silently restart or move stock.                                     |
| **Release denied or changed**          | Planner reads the reason, corrects the draft and resubmits.                                                                            | No active cards or stock changes. A changed quantity, route or site invalidates a prior decision.                                                             |
| **No reviewer or inspector**           | Authorized administrator resolves the assignment.                                                                                      | The report requires another eligible inspector. A required inspection cannot be skipped by turning off ordinary Inbox approvals.                              |
| **Customer cancels after work begins** | Planner checks the linked order and stops new work. Storekeeper reconciles inputs; supervisor decides what to do with unfinished work. | No cascading deletion. Cancel only untouched work. Otherwise close short after resolving held units, returns, costs and reservations.                         |
| **Wrong posted quantity**              | Authorized lead traces the original report and requests a correction.                                                                  | Proposed: append a linked correction. If goods have already shipped, resolve the downstream movement first. Never edit the original or create negative stock. |
| **HR or finance integration off**      | Lead uses permitted costing rates; Finance reviews the production cost statement.                                                      | No invented attendance, pay run, cash movement or general-ledger entry.                                                                                       |

## Proposed factory views

These are responsibilities, not new login roles. One person may cover several unless an independent check is required.

| Responsibility         | Starting view                     | Handoff                                                       |
| ---------------------- | --------------------------------- | ------------------------------------------------------------- |
| Production planner     | Planning → Work orders → Schedule | Ready cards to operators; shortages to Buying                 |
| Operator               | My job cards                      | Next operation or held output to Quality                      |
| Storekeeper            | Materials & WIP                   | Issued inputs, returns and accepted receipts to Inventory     |
| Inspector              | Quality → Awaiting inspection     | Passed quantity to receiver; defects to rework or disposition |
| Supervisor             | Exceptions and assigned reviews   | Decision with reason to the requester; no automatic posting   |
| Maintenance technician | Machines & maintenance            | Availability back to planner, not automatic restart           |
| Finance reviewer       | Performance → View details        | Differences to production lead; no payroll edits              |

**Review before expanding:** Should reviews depend on thresholds? Who will cover independent inspections at each site? How should normal scrap costs be treated? See [the proposed defaults and decision owners](specs/2026-12-25-production-expansion-design.md#decisions).
