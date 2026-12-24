# Staff & HR

Employee records, a time clock with weekly timesheets, leave with approvals, and weekly gross payroll with separate review and payment recording. Everyone gets a staff directory and their own time and leave page; pay and personal details stay with HR.

## Features

- **Employee records**: job title, department, manager, type (full-time, part-time, contractor, intern), start and end dates, and a link to their app account
- **Private details**, visible only with `hr: manage`: pay (hourly or salary), birthday, home address, emergency contact, notes
- **Staff directory** for everyone: name, role, department, work email and phone
- **Time clock**: clock in and out with a note; HR can add, correct or delete entries, and every correction is logged with the times before and after
- **Timesheets**: a week per page in your time zone, daily totals, overtime past the weekly hours you set, and CSV or Excel export
- **Leave types** with days per year (or no limit), paid or unpaid
- **Holidays and work days**: leave only counts working days, so a week off with a holiday in it takes four days
- **Requests and approvals**: people ask, their manager (or owners and admins) approve or decline with a note, and everyone hears about it. HR can record leave directly, and adjust a balance for carry-over or corrections
- **Who's off**: today and the next 30 days, showing names and dates only, never the reason or kind of leave
- **People who left** stay on record (marked as left); only records added by mistake can be deleted

## Weekly payroll

HR managers can open **HR → Payroll** or **Attendance → Review payroll**. Drafts use current rates, leave types and schedules even for past weeks. Submitted, approved and paid weeks use a saved copy. It defaults to the last completed Monday–Sunday week in the HR time zone. Select any day to change the week.

- **Hourly:** pay completed shifts using the same whole minutes and local start day as Attendance. Choose 1×, 1.25×, 1.5× or 2× for minutes above the weekly threshold. Each approved paid leave day adds weekly hours divided by workdays; half days count half. Leave does not create overtime.
- **Salary:** divide annual pay by 52, prorate for scheduled days employed and subtract unpaid leave. Paid leave is already included. Holidays and non-workdays do not consume leave.
- **Review before exporting:** totals are separate by currency. An open shift, missing rate, pending leave, shift outside employment or conflicting shift and approved leave puts the employee on hold. The row stays in CSV and Excel with an explanation and **blank** gross pay. The server checks access and recalculates the report; a changed report or business invalidates an old download.
### From review to payment

1. **Submit for review.** Only a completed week with positive pay and no unresolved employees is eligible. The server recalculates and checks the version on the page. The submission saves the figures, overtime basis and employee breakdown.
2. **Review.** Another HR manager opens the week from the HR overview or Payroll. Return it with a reason if anything is wrong. The submitter can also withdraw it. If the live figures have changed, return and resubmit instead of approving. A previous submission cannot be reused.
3. **Approve.** A different manager must approve. Approval permanently locks this pay run; later employee, leave or timesheet corrections do not rewrite it. Approval alone posts nothing.
4. **Record payment.** Only after paying the full approved amounts externally, enter the payment reference. In one database transaction, the run becomes paid, the audit log records the action and Finance receives one outgoing entry per nonzero currency on the posting date. Do not also enter the same payment as an expense.

All actions require `hr: manage` in the current business. The shared audit summary omits individual wages, reasons and references. For privacy, payroll review is in HR, not a general approval queue. This is gross payroll only: no tax calculation, deductions, partial payments or bank transfers.

## Integrity and security

| Risk                             | Defense                                                                                                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pay and personal details leaking | Stripped on the server unless the caller has `hr: manage`; the directory returns six public fields only. The audit log records which fields changed, never their values |
| Double clock-ins                 | One open entry per person (unique index). Tests press clock-in 5 times at once: one entry                                                                               |
| Overlapping or padded time       | A Postgres exclusion constraint refuses overlapping entries for the same person, even with direct SQL. Entries can't start in the future or run over 24 hours           |
| Overdrawn leave                  | Requests count pending leave against the balance; checks run under a row lock on the person, so three requests at once can't overspend. Approval checks again           |
| Overlapping leave                | An exclusion constraint refuses overlapping pending or approved leave for the same person                                                                               |
| Approving your own leave         | Refused for everyone, owners included                                                                                                                                   |
| Rewriting decisions              | A trigger makes declined and cancelled leave final, and lets approved leave only be cancelled. Balance adjustments are append-only                                      |
| Reporting loops                  | Nobody can manage themselves or anyone above them in the reporting line                                                                                                 |
| Other organizations' data        | Every query filters by the session's org; employees, departments, managers, time and leave use composite `(…, org_id)` foreign keys; accounts must be org members       |
| CSV formula injection            | Exported cells starting with `=`, `+`, `-` or `@` are neutralized                                                                                                       |

## Permissions

`hr: ["self", "read", "approve", "manage"]`. Members get `self`: the directory, their own clock and their own leave. Admins and owners get everything.

## Use the pieces

```ts
import { countLeave, formatDays } from "@templates/hr/definitions" // browser-safe
import { clockIn, requestLeave, timesheet } from "@templates/hr" // server

await clockIn(ctx, "Opening")
await requestLeave(ctx, { leaveTypeId, startDay: "2027-01-04", endDay: "2027-01-08" })
const week = await timesheet(ctx, { week: "2027-01-04" })
```

## Connections

- **Bookings:** direct HR entries and leave decisions both check for pending or confirmed bookings. Neither path allows self-approval.
- **Point of sale:** the till can require the cashier to be clocked in.

## Make it yours

- **Breaks**: add a "break" kind to time entries and subtract them from totals.
- **Geofenced clock-in**: check the browser's location before calling `clockIn`.
- **Accrual**: instead of a fixed yearly allowance, add an adjustment each month with a scheduled job.
- **Documents**: attach contracts and IDs with the Files module, readable only with `hr: manage`.

## Setup

`pnpm --filter @templates/db db:migrate` applies the [payroll migration](../db/drizzle/0043_payroll_runs.sql) and creates the tables, the `btree_gist` extension and the overlap constraints. It needs the Auth, Audit log and Notifications modules.
