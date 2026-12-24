import type { BookingStatus } from "@templates/bookings/definitions"
import type { ExpenseStatus } from "@templates/expenses/definitions"
import type { InvoiceKind, InvoiceState } from "@templates/invoicing/definitions"
import type { JobStatus } from "@templates/jobs/definitions"
import type { OrderStatus } from "@templates/orders/definitions"
import type { BillStatus } from "@templates/payables/definitions"
import type { SaleState } from "@templates/pos/definitions"
import type { WorkOrderStatus } from "@templates/production/definitions"
import type { PurchaseOrderStatus, RequisitionStatus } from "@templates/purchasing/definitions"
import type { TaskStatus } from "@templates/tasks/definitions"
import type { WorkflowStep } from "@templates/ui/workflow-stepper"

// Project the current path, not an audit trail. Optional milestones are only
// shown as complete when the document actually records them.
function path(
  past: string[],
  label: string,
  next: string[] = [],
  state: WorkflowStep["state"] = "current",
): WorkflowStep[] {
  return [
    ...past.map((label) => ({ label, state: "complete" as const })),
    { label, state },
    ...next.map((label) => ({ label, state: "upcoming" as const })),
  ]
}
const finish = (past: string[], label: string) => path(past, label, [], "complete")
const stop = (past: string[], label = "Cancelled") => path(past, label, [], "stopped")
const waiting = (past: string[], label: string, next: string[]) =>
  path(past, label, next, "waiting")
const rejected = (past: string[]) => path(past, "Rejected", [], "rejected")
const draft = ["Draft"]

export function expenseFlow(status: ExpenseStatus, reviewed: boolean) {
  const submitted = ["Submitted"]
  switch (status) {
    case "submitted":
      return waiting(submitted, "Pending approval", ["Posted"])
    case "approved":
      return finish(reviewed ? [...submitted, "Approved"] : submitted, "Posted")
    case "rejected":
      return rejected(submitted)
    case "cancelled":
      return stop(submitted)
  }
}

export function requestFlow(r: {
  status: RequisitionStatus
  submittedAt: Date | null
  decidedAt: Date | null
}) {
  switch (r.status) {
    case "draft":
      return path([], "Draft", ["Submitted", "Approved", "Ordered"])
    case "submitted":
      return waiting(draft, "Pending approval", ["Approved", "Ordered"])
    case "approved":
      return path(draft, "Approved", ["Ordered"])
    case "ordered":
      return finish([...draft, "Approved"], "Ordered")
    case "rejected":
      return rejected([...draft, "Submitted"])
    case "cancelled":
      return stop([
        ...draft,
        ...(r.submittedAt ? ["Submitted"] : []),
        ...(r.decidedAt ? ["Decision recorded"] : []),
      ])
  }
}

export function purchaseFlow(po: {
  status: PurchaseOrderStatus
  approvedAt: Date | null
  sentAt: Date | null
  receivedAt: Date | null
}) {
  const beforeDelivery = [
    ...draft,
    ...(po.approvedAt ? ["Approved"] : []),
    ...(po.sentAt ? ["Sent"] : []),
  ]
  switch (po.status) {
    case "draft":
      return path([], "Draft", ["Approved", "Received"])
    case "pending_approval":
      return waiting(draft, "Pending approval", ["Approved", "Received"])
    case "approved":
      return path(draft, "Approved", ["Received"])
    case "sent":
      return path([...draft, "Approved"], "Sent", ["Received"])
    case "partially_received":
      return path(beforeDelivery, "Partly received", ["Received"])
    case "received":
      return finish(beforeDelivery, "Received")
    case "closed":
      return finish([...beforeDelivery, ...(po.receivedAt ? ["Received"] : [])], "Closed")
    case "cancelled":
      return stop(beforeDelivery)
  }
}

export function billFlow(b: {
  status: BillStatus
  approvedAt: Date | null
  holdReleasedAt: Date | null
}) {
  const ready = b.holdReleasedAt ? [...draft, "Hold released"] : draft
  switch (b.status) {
    case "draft":
      return path([], "Draft", ["To pay", "Paid"])
    case "on_hold":
      return waiting(draft, "On hold", ["To pay", "Paid"])
    case "pending_approval":
      return waiting(ready, "Pending approval", ["To pay", "Paid"])
    case "approved":
      return path(ready, "To pay", ["Paid"])
    case "partially_paid":
      return path([...ready, "To pay"], "Part paid", ["Paid"])
    case "paid":
      return finish([...ready, "To pay"], "Paid")
    case "void":
      return stop(b.approvedAt ? [...ready, "To pay"] : ready, "Void")
  }
}

export function orderFlow(o: { status: OrderStatus; confirmedAt: Date | null }) {
  switch (o.status) {
    case "draft":
      return path([], "Draft", ["Confirmed", "Fulfilled"])
    case "confirmed":
      return path(draft, "Confirmed", ["Fulfilled"])
    case "fulfilled":
      return finish([...draft, "Confirmed"], "Fulfilled")
    case "cancelled":
      return stop(o.confirmedAt ? [...draft, "Confirmed"] : draft)
  }
}

export function invoiceFlow(inv: { kind: InvoiceKind; sentAt: Date | null }, state: InvoiceState) {
  const issued = [...draft, "Sent"]
  switch (state) {
    case "draft":
      return path([], "Draft", ["Sent", inv.kind === "quote" ? "Decision" : "Paid"])
    case "sent":
      return path(draft, "Sent", ["Decision"])
    case "accepted":
      return finish(issued, "Accepted")
    case "declined":
      return stop(issued, "Declined")
    case "expired":
      return stop(issued, "Expired")
    case "void":
      return stop(inv.sentAt ? issued : draft, "Void")
    case "open":
      return path(draft, "Open", ["Paid"])
    case "partial":
      return path([...draft, "Open"], "Partly paid", ["Paid"])
    case "overdue":
      return waiting([...draft, "Open"], "Overdue", ["Paid"])
    case "paid":
      return finish([...draft, "Open"], "Paid")
  }
}

export function workOrderFlow(wo: {
  status: WorkOrderStatus
  releasedAt: Date | null
  startedAt: Date | null
}) {
  switch (wo.status) {
    case "draft":
      return path([], "Draft", ["Released", "In progress", "Completed"])
    case "released":
      return path(draft, "Released", ["In progress", "Completed"])
    case "in_progress":
      return path([...draft, "Released"], "In progress", ["Completed"])
    case "completed":
      return finish([...draft, "Released", "In progress"], "Completed")
    case "cancelled":
      return stop([
        ...draft,
        ...(wo.releasedAt ? ["Released"] : []),
        ...(wo.startedAt ? ["In progress"] : []),
      ])
  }
}

export function jobFlow(
  j: { status: JobStatus; startedAt: Date | null; signedOffAt: Date | null },
  requiresSignOff: boolean,
) {
  const work = ["Not started", "In progress"]
  const next = requiresSignOff ? ["Sign-off", "Completed"] : ["Completed"]
  const done = j.signedOffAt ? [...work, "Signed off"] : work
  switch (j.status) {
    case "draft":
      return path([], "Not started", ["In progress", ...next])
    case "in_progress":
      return j.signedOffAt
        ? path(work, "Signed off", ["Completed"])
        : path(["Not started"], "In progress", next)
    case "awaiting_signoff":
      return waiting(work, "Waiting for sign-off", ["Completed"])
    case "completed":
      return finish(done, "Completed")
    case "cancelled":
      return stop(j.startedAt ? done : ["Not started"])
  }
}

export function bookingFlow(status: BookingStatus) {
  switch (status) {
    case "pending":
      return waiting(["Booked"], "Pending approval", ["Confirmed", "Completed"])
    case "confirmed":
      return path(["Booked"], "Confirmed", ["Completed"])
    case "completed":
      return finish(["Booked", "Confirmed"], "Completed")
    case "cancelled":
      return stop(["Booked"])
    case "no_show":
      return stop(["Booked", "Confirmed"], "No-show")
  }
}

export function taskFlow(status: TaskStatus) {
  switch (status) {
    case "todo":
      return path([], "To do", ["In progress", "Done"])
    case "in_progress":
      return path(["To do"], "In progress", ["Done"])
    case "done":
      return finish(["To do"], "Done")
  }
}

// A paid sale is final. A refund is not an expected next step.
export function saleFlow(state: SaleState) {
  switch (state) {
    case "paid":
      return finish(["Sale recorded"], "Paid")
    case "partly_refunded":
      return path(["Sale recorded", "Paid"], "Partly refunded")
    case "refunded":
      return finish(["Sale recorded", "Paid"], "Refunded")
  }
}
