# Phase 2L · Notification Center

[My Work](./2026-12-24-my-work-design.md) answers “what can I do now?” The old bell and latest 100 notifications only answered “what happened?” Reading a message cannot stand in for completing work.

- **D1 · Live reminders.** On opening the bell or center, show overdue assigned work, current approval and leave decisions, and unread exceptions (low stock, till differences and cancelled orders or bookings). Open the appropriate queue. No cron dependency, duplicate rows or reminder emails.
- **D2 · Personal controls.** Each membership can show, snooze until tomorrow or for seven days, or turn off each reminder panel. Use business calendar dates and existing membership workspace preferences. Account-wide delivery channels and mandatory notices stay separate.
- **D3 · Safety.** Resolve membership and allowed destinations from the session. Use existing approval routing, exclude own leave, never treat historical delivery as decision authority. Keep aggregate retail exceptions away from site-limited users. Reject stale membership writes.
- **D4 · History.** Keep read and unread events in a searchable, paged feed with an unread exceptions filter. Count messages, not reminders, in the unread badge. Marking events read does not complete a task or approval.

Done when the [checks](../plans/2026-12-24-notification-center.md) pass on disposable data. No schema change.
