/**
 * Every business event and what it carries. A module announces one when
 * something happened ("a deal was won"); any module can react to it without
 * the two knowing about each other. Safe to import in the browser.
 *
 * Adding an event: add it here, emit it from the module, and list it in
 * EVENT_LABELS. Payloads hold IDs and the few values a subscriber needs;
 * subscribers load anything else themselves.
 */
export type EventMap = {
  "deal.won": {
    dealId: string
    customerId: string | null
    valueCents: number | null
    currency: string | null
  }
  "sale.completed": {
    saleId: string
    customerId: string | null
    totalCents: number
    currency: string
  }
  "sale.refunded": { saleId: string; refundId: string; amountCents: number; currency: string }
  "invoice.paid": {
    invoiceId: string
    customerId: string | null
    totalCents: number
    currency: string
  }
  "stock.low": { movementId?: string; productId: string; onHand: number; reorderPoint: number }
  "booking.completed": { bookingId: string; customerId: string | null; serviceId: string | null }
  "membership.joined": { membershipId: string; customerId: string; planId: string }
  "membership.renewed": { membershipId: string; customerId: string; periodId: string }
  "leave.approved": {
    leaveRequestId: string
    employeeId: string
    startDate: string
    endDate: string
  }
  "approval.requested": { requestId: string; docType: string; docId: string }
  "approval.decided": { requestId: string; docType: string; docId: string; approved: boolean }
  "expense.approved": { expenseId: string; amountCents: number; currency: string }
  "purchase_request.approved": { requestId: string; totalCents: number; currency: string }
  "purchase_order.approved": {
    purchaseOrderId: string
    supplierId: string
    totalCents: number
    currency: string
  }
  "purchase_order.sent": { purchaseOrderId: string; supplierId: string }
  "goods.received": {
    receiptId: string
    purchaseOrderId: string
    supplierId: string
    acceptedCents: number
    currency: string
  }
  "order.confirmed": { orderId: string; customerId: string; totalCents: number; currency: string }
  "work_order.released": { workOrderId: string; productId: string; quantityMilli: number }
  "work_order.completed": {
    workOrderId: string
    productId: string
    producedMilli: number
    unitCostCents: number
    finished: boolean
  }
  "job.started": { jobId: string; customerId: string; priceCents: number; currency: string }
  "job.completed": {
    jobId: string
    customerId: string
    priceCents: number
    costCents: number
    currency: string
  }
  "bill.approved": {
    billId: string
    supplierId: string
    totalCents: number
    currency: string
    dueDate: string
  }
  "bill.paid": { billId: string; supplierId: string; totalCents: number; currency: string }
  "supplier.paid": {
    paymentId: string
    billId: string
    supplierId: string
    amountCents: number
    currency: string
  }
  "supplier.credited": {
    creditId: string
    supplierId: string
    amountCents: number
    currency: string
  }
  "purchase.returned": {
    returnId: string
    purchaseOrderId: string
    supplierId: string
    totalCents: number
    currency: string
  }
}

export type EventType = keyof EventMap

export const EVENT_LABELS: Record<EventType, string> = {
  "deal.won": "Deal won",
  "sale.completed": "Sale completed",
  "sale.refunded": "Sale refunded",
  "invoice.paid": "Invoice paid",
  "stock.low": "Stock running low",
  "booking.completed": "Booking completed",
  "membership.joined": "Member joined",
  "membership.renewed": "Membership renewed",
  "leave.approved": "Leave approved",
  "approval.requested": "Approval requested",
  "approval.decided": "Approval decided",
  "expense.approved": "Expense approved",
  "purchase_request.approved": "Purchase request approved",
  "purchase_order.approved": "Purchase order approved",
  "purchase_order.sent": "Purchase order sent",
  "goods.received": "Goods received",
  "purchase.returned": "Returned to supplier",
  "order.confirmed": "Order confirmed",
  "work_order.released": "Work order released",
  "work_order.completed": "Output reported",
  "job.started": "Job started",
  "job.completed": "Job completed",
  "bill.approved": "Bill approved",
  "bill.paid": "Bill paid",
  "supplier.paid": "Supplier paid",
  "supplier.credited": "Supplier credit",
}

export const EVENT_TYPES = Object.keys(EVENT_LABELS) as EventType[]

/** How many times a subscriber is tried before its delivery stays failed. */
export const MAX_ATTEMPTS = 6

/** Wait before retry number `attempt` (1-based): 1, 4, 16, 64 minutes... capped at 6 hours. */
export function retryDelayMs(attempt: number) {
  return Math.min(60_000 * 4 ** (attempt - 1), 6 * 3_600_000)
}
