import type { Permissions } from "@templates/auth/permissions"
import type { Features } from "@templates/features"

import { operatingWorkflows } from "./operating-workflows"

type Retail = "pos" | "inventory"
export type Step = {
  id: string
  stage: string
  lane: string
  title: string
  detail: string
  href?: string
  access?: Permissions | "assigned" | "automatic" | "pos-performance"
  independentReview?: boolean
  stockAccess?: "site" | "move"
  siteRight?: `${Retail}.${"approve" | "execute" | "direct"}`
}

// The ordered steps define the main path. A branch can point back to a step
// or end the process. IDs are local to a workflow.
type Branch = { from: string; to?: string; when: string; outcome: string; via?: Step }
export type Workflow = {
  id: string
  title: string
  summary: string
  sources: string[]
  steps: Step[]
  branches: Branch[]
  next?: { id: string; detail: string }
}

// See packages/approvals/src/index.ts (retailReview), the POS and Inventory
// services, and completeReviewAction. A decision alone never posts a change.
function retailFlow(module: Retail, enabled: boolean): Workflow {
  const pos = module === "pos"
  const href = pos ? "/pos/sales" : "/inventory"
  const request: Step = {
    id: "request",
    stage: enabled ? "Request" : "Post",
    lane: pos ? "Cashier" : "Stock clerk",
    title: pos ? (enabled ? "Request a refund" : "Issue the refund") : "Enter the count",
    siteRight: pos && !enabled ? "pos.direct" : undefined,
    detail: pos
      ? "Open the receipt. Choose items, tender and a reason."
      : "Choose the product and location. Enter the physical quantity.",
    href,
    access: pos ? { pos: ["refund"] } : { inventory: ["adjust"] },
  }
  const direct =
    "Posting without review requires direct access. If you lack it, ask the owner to set up a review."
  const exact: Branch[] = pos
    ? []
    : [
        {
          from: "request",
          when: "Count matches",
          outcome: "The count is recorded without a review.",
        },
      ]
  const record: Step = {
    id: "record",
    stage: "Verify",
    lane: pos ? "Cashier" : "Stock clerk",
    title: pos ? "Check the receipt" : "Check movements",
    detail: pos ? "Verify the refund on the sale." : "Verify the count at the same location.",
    href: pos ? href : "/inventory/movements",
    access: pos ? { pos: ["read"] } : { inventory: ["read"] },
  }
  return {
    id: pos ? "refund" : "count",
    title: pos ? "POS refunds" : "Stock counts",
    sources: [href],
    summary: enabled
      ? pos
        ? "The cashier requests a refund. If a rule matches, a reviewer must approve it before an operator can issue it."
        : "When a count difference needs review, a reviewer checks it before an operator applies the correction."
      : "Reviews are off for new requests. " + direct,
    steps: enabled
      ? [
          request,
          {
            id: "review",
            stage: "Review",
            lane: "Assigned reviewer",
            title: pos ? "Review the refund" : "Check the difference",
            detail: pos
              ? "Check the items and amount. Approve or reject in Inbox."
              : "Compare the quantities and cost. Approve or reject in Inbox.",
            href: "/approvals",
            access: "assigned",
            siteRight: `${module}.approve`,
          },
          {
            id: "complete",
            stage: "Complete",
            lane: pos ? "Refund operator" : "Count operator",
            title: pos ? "Issue the refund" : "Apply the count",
            detail: pos
              ? "Complete the approved refund with the original shift still open."
              : "Apply the approved quantity only if stock history is unchanged.",
            href: "/approvals",
            siteRight: `${module}.execute`,
            access: pos ? { pos: ["refund"] } : { inventory: ["adjust"] },
          },
        ]
      : [request, record],
    branches: enabled
      ? [
          ...exact,
          { from: "request", when: "No matching rule", outcome: direct },
          {
            from: "review",
            when: "Rejected",
            outcome: pos
              ? "No money moves. Check the reason in Your requests."
              : "Stock stays unchanged. Check the reason in Your requests.",
          },
          {
            from: "complete",
            to: "request",
            when: "Details changed",
            outcome: "Cancel the outdated request and submit a new one.",
          },
        ]
      : exact,
  }
}

// Document reviews use the existing approval rules. With approval routing
// disabled, new documents bypass the Inbox, unlike HR leave decisions.
function documentFlow(flow: Workflow, enabled: boolean): Workflow {
  if (!enabled)
    return {
      ...flow,
      summary: "Reviews are off for new submissions. " + flow.summary,
      steps: flow.steps.filter((s) => s.access !== "assigned"),
    }
  const review = flow.steps.findIndex((s) => s.access === "assigned")
  const before = flow.steps[review - 1]
  const after = flow.steps[review + 1]
  if (!before || !after) throw new Error("Missing review handoff: " + flow.id)
  return {
    ...flow,
    branches: [
      {
        from: before.id,
        to: after.id,
        when: "No matching rule",
        outcome: "The system approves the submission immediately.",
      },
      {
        from: "review",
        when: "Rejected",
        outcome: "The process stops. Read the decision before making a new submission.",
      },
      ...flow.branches,
    ],
  }
}
function review(title: string): Step {
  return {
    id: "review",
    stage: "Review",
    lane: "Assigned reviewer",
    title,
    detail: "If a rule matches, each reviewer decides in sequence.",
    href: "/approvals",
    access: "assigned",
  }
}

export function workflows(
  features: Features,
  floor?: {
    cards: boolean
    review: boolean
    materials?: boolean
    quality?: boolean
    equipment?: boolean
  },
): Workflow[] {
  const enabled = features.approvals.enabled
  const { purchasing, payables } = features
  const quotes =
    purchasing.quotes === "never"
      ? "Choose a supplier."
      : purchasing.quotes === "always"
        ? "Collect the required quotes and choose one."
        : "Check the quote threshold before choosing a supplier."
  return [
    retailFlow("pos", enabled),
    retailFlow("inventory", enabled),
    {
      id: "sale",
      title: "Register sales",
      next: {
        id: "refund",
        detail: "If a customer returns an item, start from the original receipt.",
      },
      sources: ["/pos"],
      summary: "The cashier runs the shift, takes payment and reconciles the drawer at closing.",
      steps: [
        {
          id: "open",
          stage: "Open",
          lane: "Cashier",
          title: "Open a shift",
          detail: "Choose a register and enter opening cash. CoreDesk assigns the shift reference.",
          href: "/pos",
          access: { pos: ["sell"] },
        },
        {
          id: "sell",
          stage: "Checkout",
          lane: "Cashier",
          title: "Take payment",
          detail: "Scan the SKU or barcode, check the total and record the tender.",
          href: "/pos",
          access: { pos: ["sell"] },
        },
        {
          id: "close",
          stage: "Close",
          lane: "Cashier",
          title: "Close the shift",
          detail: "Count the drawer and enter the closing cash.",
          href: "/pos",
          access: { pos: ["sell"] },
        },
      ],
      branches: [
        {
          from: "sell",
          to: "sell",
          when: "Next customer",
          outcome: "Start another sale on the same open shift.",
        },
        {
          from: "sell",
          when: "Payment confirmed",
          outcome: features.modules.inventory
            ? "CoreDesk records the receipt and money in, and deducts tracked items at the register location. Services and untracked items do not move stock. Check Stock replenishment for low items."
            : "CoreDesk records the receipt and money in. With Inventory off, sell services or untracked goods only.",
        },
        {
          from: "sell",
          when: "Review sales",
          outcome: features.automation.posJournal
            ? "See POS accounting for tax, costs and gross profit. Refresh the dashboard to see the latest posted figures."
            : "The optional POS journal is off. Cash flow still records receipts. Enabling the journal later does not post past sales.",
        },
      ],
    },
    ...operatingWorkflows(features, floor),
    {
      id: "leave",
      title: "Leave requests",
      sources: ["/hr/me", "/hr/leave"],
      summary:
        "An employee requests time off. A different person with leave approval access decides in HR, not in the shared Inbox.",
      steps: [
        {
          id: "request",
          stage: "Request",
          lane: "Employee",
          title: "Ask for leave",
          detail:
            "Check the balance, choose the type and enter dates. Use the assigned reference to follow the request.",
          href: "/hr/me",
          access: { hr: ["self"] },
        },
        {
          id: "review",
          stage: "Decision",
          lane: "Leave approver",
          title: "Decide in HR",
          detail: "Check the dates and available balance. Approve or decline.",
          href: "/hr/leave",
          access: { hr: ["approve"] },
        },
        {
          id: "result",
          stage: "Outcome",
          lane: "Employee",
          title: "Check the result",
          detail: "Read the decision and check the updated balance.",
          href: "/hr/me",
          access: { hr: ["self"] },
        },
      ],
      branches: [
        {
          from: "request",
          when: "No linked staff record",
          outcome: "Ask HR to link your account before requesting leave.",
        },
        {
          from: "review",
          to: "result",
          when: "Declined",
          outcome: "The requested days are not deducted.",
        },
        {
          from: "review",
          when: "Approved",
          outcome: features.modules.bookings
            ? "Approved days affect payroll and block linked staff availability. Resolve conflicting bookings before approval."
            : "Check approved days when preparing payroll. A locked run does not recalculate.",
        },
      ],
    },
    documentFlow(
      {
        id: "request",
        title: "Purchase requests",
        next: {
          id: "purchase",
          detail: "Each draft order has its own submission and review path.",
        },
        sources: ["/purchasing"],
        summary:
          "A requester lists what is needed. The buyer turns an approved request into draft purchase orders.",
        steps: [
          {
            id: "submit",
            stage: "Request",
            lane: "Requester",
            title: "Submit a request",
            detail: "List the items and quantities needed.",
            href: "/purchasing/requests",
            access: { purchase: ["request"] },
          },
          review("Review the request"),
          {
            id: "convert",
            stage: "Order",
            lane: "Buyer",
            title: "Draft the orders",
            detail: quotes + " Create the purchase orders.",
            href: "/purchasing/requests",
            access: { purchase: ["order"] },
          },
        ],
        branches: purchasing.requireRequest
          ? []
          : [
              {
                from: "submit",
                when: "Direct order",
                outcome: "A buyer can also start a purchase order without a request.",
              },
            ],
      },
      enabled,
    ),
    documentFlow(
      {
        id: "purchase",
        title: "Purchase orders",
        sources: ["/purchasing"],
        summary:
          "The buyer sends an approved order to the supplier. Receiving staff record what arrives.",
        steps: [
          {
            id: "submit",
            stage: "Prepare",
            lane: "Buyer",
            title: "Submit the order",
            detail: purchasing.requireRequest
              ? "Start from an approved purchase request."
              : "Open a draft or create a direct order.",
            href: "/purchasing/orders",
            access: { purchase: ["order"] },
          },
          review("Review the order"),
          {
            id: "send",
            stage: "Send",
            lane: "Buyer",
            title: "Mark as sent",
            detail: "Send the order to the supplier and mark it sent.",
            href: "/purchasing/orders",
            access: { purchase: ["order"] },
          },
          {
            id: "receive",
            stage: "Delivery",
            lane: "Receiver",
            title: "Record delivery",
            detail: purchasing.receivingQc
              ? "Record accepted and rejected quantities separately."
              : "Record quantities received against the order.",
            href: "/purchasing/orders",
            access: { purchase: ["receive"] },
          },
        ],
        branches: purchasing.partialReceipts
          ? [
              {
                from: "receive",
                to: "receive",
                when: "Partial delivery",
                outcome: "Keep the remaining quantities open for the next delivery.",
              },
            ]
          : [],
      },
      enabled,
    ),
    {
      id: "deals",
      title: "Customer deals",
      next: features.automation.wonDealCreatesOrder
        ? {
            id: "orders",
            detail:
              "Winning a deal triggers a draft sales order. Check the draft before confirming it.",
          }
        : undefined,
      sources: ["/customers", "/deals"],
      summary: "Sales staff record the customer and track an opportunity through the pipeline.",
      steps: [
        {
          id: "customer",
          stage: "Contact",
          lane: "Sales rep",
          title: "Add a customer",
          detail:
            "Find the contact by name or reference. A new contact gets one code, even if also a supplier.",
          href: "/customers",
          access: { customer: ["write"] },
        },
        {
          id: "deal",
          stage: "Pipeline",
          lane: "Deal owner",
          title: "Track the deal",
          detail: "Use the deal reference to follow the stage, value and expected close date.",
          href: "/deals",
          access: { deal: ["write"] },
        },
        {
          id: "close",
          stage: "Outcome",
          lane: "Deal owner",
          title: "Mark won or lost",
          detail: "Record the result when the customer decides.",
          href: "/deals",
          access: { deal: ["write"] },
        },
      ],
      branches: [
        {
          from: "close",
          to: "deal",
          when: "Deal reopens",
          outcome: "Move it back to an open stage to clear the close date.",
        },
      ],
    },
    {
      id: "orders",
      title: "Sales orders",
      next: {
        id: "invoices",
        detail: "Billing can create one draft invoice from a confirmed or fulfilled order.",
      },
      sources: ["/orders"],
      summary:
        "Confirmation does not reserve stock. Fulfillment ships all products from one location.",
      steps: [
        {
          id: "draft",
          stage: "Prepare",
          lane: "Sales rep",
          title: "Draft an order",
          detail: "Choose the customer, items, quantities and prices.",
          href: "/orders",
          access: { order: ["write"] },
        },
        {
          id: "confirm",
          stage: "Confirm",
          lane: "Sales rep",
          title: "Confirm the order",
          detail:
            features.modules.production && features.production.workOrdersFromSalesOrders
              ? "Check delivery details. Confirmation can draft work orders for made-to-order items."
              : "Check the lines and delivery details before confirming.",
          href: "/orders",
          access: { order: ["confirm"] },
        },
        {
          id: "ship",
          stage: "Fulfill",
          lane: "Fulfillment",
          title: "Fulfill the order",
          detail: features.modules.inventory
            ? "Choose a ship-from location. Ready means free stock covers the saved order, including repeated items. Fulfill rechecks stock."
            : "Enable Inventory to fulfill product lines. Services and fees need no stock movement.",
          href: "/orders",
          access: { order: ["fulfill"] },
          stockAccess: "move",
        },
      ],
      branches: [
        {
          from: "ship",
          to: "ship",
          when: "Insufficient stock",
          outcome:
            "Nothing ships. Choose another location or replenish the short items, then refresh stock. Do not issue the goods manually.",
        },
        {
          from: "confirm",
          when: "Cancelled",
          outcome: "An authorized person can cancel before fulfillment with a reason.",
        },
      ],
    },
    {
      id: "invoices",
      title: "Customer invoices",
      sources: ["/invoices"],
      summary:
        "Billing issues the invoice. A payment recorder applies incoming funds against the balance.",
      steps: [
        {
          id: "draft",
          stage: "Draft",
          lane: "Billing",
          title: "Prepare the invoice",
          detail: "Add customer details, line items and a due date.",
          href: "/invoices",
          access: { invoice: ["write"] },
        },
        {
          id: "send",
          stage: "Issue",
          lane: "Billing",
          title: "Issue the invoice",
          detail: "Send the invoice to assign its number and share it with the customer.",
          href: "/invoices",
          access: { invoice: ["send"] },
        },
        {
          id: "pay",
          stage: "Collect",
          lane: "Payment recorder",
          title: "Record payment",
          detail: "Enter the amount, payment method and date.",
          href: "/invoices",
          access: { payment: ["record"] },
        },
      ],
      branches: [
        {
          from: "pay",
          to: "pay",
          when: "Partly paid",
          outcome: "Record each further payment against the remaining balance.",
        },
      ],
    },
    documentFlow(
      {
        id: "expenses",
        title: "Expense submissions",
        sources: ["/expenses"],
        summary:
          "A team member records spending. Approved expenses post to the money ledger automatically.",
        steps: [
          {
            id: "submit",
            stage: "Submit",
            lane: "Submitter",
            title: "Record spending",
            detail: "Enter the amount, date, category and payment method.",
            href: "/expenses",
            access: { expense: ["submit"] },
          },
          review("Review the expense"),
          {
            id: "post",
            stage: "Posting",
            lane: "System",
            title: "Post money out",
            detail: "The approved amount is recorded as money out.",
            access: "automatic",
          },
        ],
        branches: enabled
          ? [
              {
                from: "submit",
                when: "Withdrawn",
                outcome: "The submitter or an expense manager can cancel a pending expense.",
              },
            ]
          : [],
      },
      enabled,
    ),
    documentFlow(
      {
        id: "bills",
        title: "Supplier bills",
        sources: ["/payables"],
        summary:
          "Accounts payable checks the supplier bill. A payment recorder pays the approved balance.",
        steps: [
          {
            id: "submit",
            stage: "Submit",
            lane: "Accounts payable",
            title: "Check the bill",
            detail:
              payables.matching === "three_way"
                ? "Match billed items to the order and delivery where linked."
                : payables.matching === "two_way"
                  ? "Match billed items to the purchase order where linked."
                  : "Enter the supplier reference and bill details.",
            href: "/payables",
            access: { payable: ["write"] },
          },
          review("Review the bill"),
          {
            id: "pay",
            stage: "Payment",
            lane: "Payment recorder",
            title: "Record payment",
            detail: "Apply a full or partial payment to the open balance.",
            href: "/payables",
            access: { payable: ["pay"] },
          },
        ],
        branches:
          payables.matching === "none"
            ? []
            : [
                {
                  from: "submit",
                  to: "submit",
                  when: "Mismatch",
                  outcome:
                    payables.onMismatch === "hold"
                      ? "Correct the held bill or ask a payables manager to release it with a reason."
                      : "Correct the bill before resubmitting.",
                },
              ],
      },
      enabled,
    ),
  ]
}
