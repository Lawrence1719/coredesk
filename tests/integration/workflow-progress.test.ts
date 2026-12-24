import { expect, it } from "vitest"
import {
  billFlow,
  bookingFlow,
  expenseFlow,
  invoiceFlow,
  jobFlow,
  orderFlow,
  purchaseFlow,
  requestFlow,
  saleFlow,
  taskFlow,
  workOrderFlow,
} from "@/lib/record-workflows"

const at = new Date("2026-01-01T10:00:00Z")
const labels = (steps: { label: string }[]) => steps.map((s) => s.label)

it("distinguishes automatic posting from approval and a pending decision", () => {
  expect(labels(expenseFlow("approved", false))).toEqual(["Submitted", "Posted"])
  expect(labels(expenseFlow("approved", true))).toEqual(["Submitted", "Approved", "Posted"])
  expect(expenseFlow("submitted", false).map((s) => s.state)).toEqual([
    "complete",
    "waiting",
    "upcoming",
  ])
  expect(expenseFlow("rejected", false)).toEqual([
    { label: "Submitted", state: "complete" },
    { label: "Rejected", state: "rejected" },
  ])
})

it("does not mark an optional dispatch or full receipt complete on a short-closed order", () => {
  const po = { approvedAt: at, sentAt: null, receivedAt: null }
  expect(labels(purchaseFlow({ ...po, status: "closed" }))).toEqual(["Draft", "Approved", "Closed"])
  expect(labels(purchaseFlow({ ...po, sentAt: at, receivedAt: at, status: "closed" }))).toEqual([
    "Draft",
    "Approved",
    "Sent",
    "Received",
    "Closed",
  ])
  expect(purchaseFlow({ ...po, sentAt: at, status: "partially_received" }).slice(-2)).toEqual([
    { label: "Partly received", state: "current" },
    { label: "Received", state: "upcoming" },
  ])
  expect(purchaseFlow({ ...po, approvedAt: null, status: "pending_approval" })[1]?.state).toBe(
    "waiting",
  )
})

it("stops withdrawn or rejected requests and void bills without suggesting a future payment", () => {
  expect(labels(requestFlow({ status: "cancelled", submittedAt: null, decidedAt: null }))).toEqual([
    "Draft",
    "Cancelled",
  ])
  expect(requestFlow({ status: "rejected", submittedAt: at, decidedAt: at }).at(-1)?.state).toBe(
    "rejected",
  )
  expect(labels(billFlow({ status: "void", approvedAt: null, holdReleasedAt: null }))).toEqual([
    "Draft",
    "Void",
  ])
  expect(billFlow({ status: "on_hold", approvedAt: null, holdReleasedAt: null })[1]).toEqual({
    label: "On hold",
    state: "waiting",
  })
  expect(labels(billFlow({ status: "paid", approvedAt: at, holdReleasedAt: at }))).toEqual([
    "Draft",
    "Hold released",
    "To pay",
    "Paid",
  ])
})

it("does not invent skipped reviews, sign-offs or intermediate stages", () => {
  const j = { signedOffAt: null, startedAt: at, status: "in_progress" as const }
  expect(labels(jobFlow(j, false))).not.toContain("Sign-off")
  expect(labels(jobFlow(j, true))).toContain("Sign-off")
  expect(labels(jobFlow({ ...j, status: "completed" }, true))).not.toContain("Signed off")
  expect(labels(jobFlow({ ...j, signedOffAt: at, status: "completed" }, false))).toContain(
    "Signed off",
  )
  expect(labels(bookingFlow("confirmed"))).not.toContain("Pending approval")
  expect(bookingFlow("pending")[1]?.state).toBe("waiting")
  expect(labels(taskFlow("done"))).toEqual(["To do", "Done"])
  expect(labels(workOrderFlow({ status: "cancelled", releasedAt: null, startedAt: null }))).toEqual(
    ["Draft", "Cancelled"],
  )
  expect(labels(orderFlow({ status: "cancelled", confirmedAt: at }))).toEqual([
    "Draft",
    "Confirmed",
    "Cancelled",
  ])
})

it("keeps quotes distinct from invoices and does not advertise refunds as the next sale step", () => {
  expect(labels(invoiceFlow({ kind: "quote", sentAt: at }, "declined"))).toEqual([
    "Draft",
    "Sent",
    "Declined",
  ])
  expect(invoiceFlow({ kind: "invoice", sentAt: at }, "overdue").slice(-2)).toEqual([
    { label: "Overdue", state: "waiting" },
    { label: "Paid", state: "upcoming" },
  ])
  expect(saleFlow("paid").every((s) => s.state === "complete")).toBe(true)
  expect(saleFlow("refunded").at(-1)).toEqual({ label: "Refunded", state: "complete" })
})
