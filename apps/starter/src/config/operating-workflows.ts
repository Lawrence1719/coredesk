import type { Features } from "@templates/features"
import type { Step, Workflow } from "./workflows"

// Business handovers, not live documents. See the Desk manual and the
// cross-module scenarios in docs/design/2026-12-25-integration-audit.md.
function replenishment({ modules, purchasing, production }: Features): Workflow {
  const branches: Workflow["branches"] = []
  if (modules.purchasing)
    branches.push({
      from: "alert",
      when: "Bought items",
      outcome: purchasing.autoRequestOnLowStock
        ? "CoreDesk adds the item to a draft purchase request unless it already has an open request or incoming order. Review and submit the draft. It does not order goods."
        : "Check incoming orders and open requests, then create a purchase request manually if needed.",
    })
  if (modules.production)
    branches.push({
      from: "alert",
      when: "Made for stock",
      outcome: production.autoWorkOrderOnLowStock
        ? "With an active recipe, a location and no open work order, CoreDesk prepares a draft work order. A planner must release it."
        : "Check open work orders. A planner can create and release a work order manually.",
    })
  if (modules.tasks)
    branches.push({
      from: "verify",
      when: "Stock recovers",
      outcome:
        "Rising above the reorder point closes the reorder task. Check outstanding drafts separately.",
    })
  return {
    id: "replenishment",
    title: "Stock replenishment",
    sources: ["/inventory"],
    summary:
      "Reorder points use total stock across locations. Moving stock between locations does not trigger a reorder.",
    steps: [
      {
        id: "setup",
        stage: "Set up",
        lane: "Stock manager",
        title: "Set the reorder point",
        detail:
          "Leave SKU blank for an automatic code or enter an existing label. Set a positive threshold, reorder quantity and replenishment method.",
        href: "/inventory",
        access: { inventory: ["manage"] },
      },
      {
        id: "alert",
        stage: "Detect",
        lane: "CoreDesk",
        title: "Flag low stock",
        detail: modules.tasks
          ? "When stock falls to or below the threshold, CoreDesk checks the level again before notifying owners and admins and opening a reorder task."
          : "When stock falls to or below the threshold, CoreDesk checks the level again before notifying owners and admins.",
        access: "automatic",
      },
      {
        id: "verify",
        stage: "Follow up",
        lane: "Stock manager",
        title: "Check the shortage",
        detail:
          "Review what is already on the way. After restocking, check the movement and new balance.",
        href: "/inventory/movements",
        access: { inventory: ["read"] },
      },
    ],
    branches,
    next: { id: "request", detail: "For bought items, follow the request through purchasing." },
  }
}

function posAccounting({ modules }: Features): Workflow {
  return {
    id: "pos-accounting",
    title: "POS accounting",
    sources: ["/pos/sales"],
    summary:
      "The POS journal starts with new receipts when enabled. Cash received and gross profit measure different things.",
    steps: [
      {
        id: "sell",
        stage: "Checkout",
        lane: "Cashier",
        title: "Take payment",
        detail: "Check discounts, tax and tender. Confirm once and keep the receipt.",
        href: "/pos",
        access: { pos: ["sell"] },
      },
      {
        id: "post",
        stage: "Record",
        lane: "CoreDesk",
        title: "Post the sale",
        detail: modules.inventory
          ? "The journal records sales, tax and tender. Tracked goods leave stock at their checkout cost."
          : "The journal records sales, tax and tender. Untracked goods and services have no inventory cost.",
        access: "automatic",
      },
      {
        id: "report",
        stage: "Review",
        lane: "Finance",
        title: "Check POS performance",
        detail:
          "Choose a period. Compare net sales by currency. Gross profit uses only tracked sales less their cost.",
        href: "/dashboard",
        access: "pos-performance",
      },
    ],
    branches: [
      {
        from: "report",
        when: "No profit figure",
        outcome:
          "Check for missing costs, skipped postings or no tracked sales. Use Review receipt when available. Changing a cost later does not rewrite a sale.",
      },
      {
        from: "post",
        when: "Refund issued",
        outcome: modules.inventory
          ? "Refunds reduce money in. Only a restocked tracked return restores stock and reverses cost at the original checkout rate."
          : "A refund reduces money in. Reconcile the actual tender separately.",
      },
    ],
    next: { id: "refund", detail: "Start a return from the original receipt." },
  }
}

const payroll: Workflow = {
  id: "payroll",
  title: "Payroll",
  sources: ["/hr/payroll"],
  summary:
    "Payroll stays in HR, even when Inbox approvals are off. Two different HR managers must submit and approve each run.",
  steps: [
    {
      id: "prepare",
      stage: "Prepare",
      lane: "HR manager",
      title: "Submit the pay run",
      detail:
        "Choose the period. Check rates, shifts, leave, overtime and adjustments against gross and net pay.",
      href: "/hr/payroll",
      access: { hr: ["manage"] },
    },
    {
      id: "approve",
      stage: "Review",
      lane: "Second HR manager",
      title: "Approve the figures",
      detail:
        "The submitter cannot approve. Check each employee’s figures. Approval locks the run and makes payslips available.",
      href: "/hr/payroll",
      access: { hr: ["manage"] },
      independentReview: true,
    },
    {
      id: "pay",
      stage: "Payment",
      lane: "HR manager",
      title: "Record payment",
      detail:
        "Pay in full outside CoreDesk first. Enter the reference to record net pay as money out by currency.",
      href: "/hr/payroll",
      access: { hr: ["manage"] },
    },
  ],
  branches: [
    {
      from: "approve",
      to: "prepare",
      when: "Inputs changed",
      outcome:
        "Return the run with a reason, correct the records and resubmit. The submitter can also withdraw a pending run.",
    },
    {
      from: "approve",
      when: "Already approved",
      outcome:
        "Approval records the amounts owed, not a payout. Report errors to the payroll owner. Later timesheet edits cannot change a locked run.",
    },
    {
      from: "pay",
      when: "Deductions due",
      outcome:
        "Handle remittances separately. CoreDesk does not transfer funds. Do not record payroll again as an expense.",
    },
  ],
}

// Both services collect against the original charge, not the customer total.
function collections(source: "bookings" | "memberships", invoicing: boolean): Workflow {
  const visit = source === "bookings"
  const screen: Pick<Step, "href" | "access" | "lane"> = visit
    ? { href: "/bookings", access: { booking: ["write"] }, lane: "Booking staff" }
    : { href: "/memberships", access: { membership: ["sell"] }, lane: "Member services" }
  return {
    id: source,
    title: visit ? "Booking payments" : "Membership payments",
    sources: ["/" + source],
    summary: visit
      ? "Completing a visit is not the same as collecting payment. Use this path for a walk-in or individual."
      : "Each sign-up or renewal has its own balance. Use this path when a member will pay later.",
    steps: [
      {
        ...screen,
        id: "start",
        stage: visit ? "Visit" : "Enrollment",
        title: visit ? "Complete the visit" : "Choose Collect later",
        detail: visit
          ? "Confirm the appointment if needed. After providing the service, mark the visit completed."
          : "Check the customer, plan, price and dates. Start or renew the membership without recording cash.",
      },
      {
        id: "charge",
        stage: "Balance",
        lane: "CoreDesk",
        title: "Open the balance",
        detail: visit
          ? "The completed visit fixes the price and currency. The amount is due but not yet money in."
          : "The new period appears under Outstanding payments. Older unpaid periods stay open.",
        access: "automatic",
      },
      {
        ...screen,
        id: "collect",
        stage: "Receipt",
        title: "Record payment",
        detail: visit
          ? "Open the outstanding visit. Enter the amount received and method. Only that amount enters cash flow."
          : "Under Payments by period, select the dates and record only what you received. Finance shows that receipt.",
      },
    ],
    branches: [
      {
        from: "start",
        when: visit ? "Free or missed visit" : "Paid or waived",
        outcome: visit
          ? "Free visits have no balance. Mark a missed appointment as a no-show rather than completing it."
          : "Select cash, card or other only for a full payment already received. A waived period needs no collection.",
      },
      {
        from: "start",
        when: visit ? "Company visit" : "Invoice selected",
        outcome: !invoicing
          ? visit
            ? "Invoicing is off. Enable it before completing a priced company visit. Do not collect it as a walk-in."
            : "Invoicing is off. Use direct collection or enable Invoicing before choosing invoice billing."
          : visit
            ? "Completing a priced company visit drafts an invoice. Record payment there, not on the visit."
            : "Issue the draft invoice and record payment there. Do not also collect on the membership.",
      },
      {
        from: "collect",
        to: "collect",
        when: "Part paid",
        outcome:
          "The remainder stays due. Reopen the same balance for the next receipt. If interrupted, check existing receipts before retrying. Recording a payment does not charge a card.",
      },
    ],
    next: { id: "invoices", detail: "For invoice billing, follow the invoice through payment." },
  }
}

type Floor = {
  cards: boolean
  review: boolean
  materials?: boolean
  quality?: boolean
  equipment?: boolean
}
function production({ production: settings, modules }: Features, floor?: Floor): Workflow {
  const review: Step[] = floor?.review
    ? [
        {
          id: "request-review",
          stage: "Draft",
          lane: "Planner",
          title: "Send for review",
          detail:
            "Check the pinned plan and send the draft to a different reviewer. Edits invalidate the decision.",
          href: "/production/work-orders",
          access: { production: ["write"] },
          stockAccess: "site",
        },
        {
          id: "review-release",
          stage: "Review",
          lane: "Reviewer",
          title: "Review release",
          detail:
            "Check quantity, location and route. Approve or return with a reason. Approval alone never releases work.",
          href: "/approvals",
          access: { production: ["review"] },
          independentReview: true,
          stockAccess: "site",
        },
      ]
    : []
  const cards: Step[] = floor?.cards
    ? [
        {
          id: "dispatch",
          stage: "Dispatch",
          lane: "Dispatcher",
          title: "Assign job cards",
          detail: "Assign each operation at the order location. The recipe fixes their sequence.",
          href: "/production/job-cards",
          access: { production: ["dispatch"] },
          stockAccess: "site",
        },
        {
          id: "handoff",
          stage: "Make",
          lane: "Operator",
          title: "Hand off finished units",
          detail:
            "Start or resume your timer. Hand off only what you finished. The final step limits the output report; no card posts stock.",
          href: "/production/job-cards",
          access: { production: ["work"] },
          stockAccess: "site",
        },
      ]
    : []

  const exceptions: Workflow["branches"] = []
  if (floor?.equipment) {
    cards.unshift({
      id: "schedule",
      href: "/production/schedule",
      lane: "Planner",
      stage: "Capacity",
      title: "Book machine time",
      detail:
        "Publish shifts in Machines & maintenance. Book each operation in order. Check setup time, breaks and the projected finish against the due date.",
      access: { production: ["schedule"] },
      stockAccess: "site",
    })
    exceptions.push({
      from: "handoff",
      to: "schedule",
      when: "Machine breakdown",
      outcome:
        "Affected timers pause without a handoff. Rebook affected cards in order. Clearing a ticket does not restart work.",
      via: {
        id: "maintenance",
        stage: "Downtime",
        lane: "Technician",
        title: "Report and clear a breakdown",
        detail:
          "Record the fault immediately. After repair and testing, clear the ticket with a resolution.",
        href: "/production/machines",
        access: { production: ["maintain"] },
        stockAccess: "site",
      },
    })
  }
  if (floor?.cards) {
    exceptions.push(
      {
        from: floor.review ? "request-review" : "release",
        when: "No route",
        outcome:
          "Ask a production manager to publish a route for this recipe version and location. Apply it on the draft before continuing.",
      },
      {
        from: "handoff",
        to: "output",
        when: "Use recorded time instead of recipe time",
        via: {
          id: "review-time",
          lane: "Reviewer",
          stage: "Before output",
          title: "Review card time",
          detail:
            "When all steps have handed off the same quantity, a dispatcher can request review in Performance. A different person who did not log time decides in Approvals.",
          href: "/approvals",
          access: { production: ["approve_time"] },
          stockAccess: "site",
          independentReview: true,
        },
        outcome:
          "Report exactly the approved batch without manual minutes. Starting another timer requires a fresh review. No pay is created.",
      },
      {
        from: "output",
        to: "handoff",
        when: "Not enough units handed off",
        outcome:
          "Good units plus scrap cannot exceed unreported units from the final card. Send replacements through every operation.",
      },
    )
  }
  if (floor?.review)
    exceptions.push({
      from: "review-release",
      to: "request-review",
      when: "Rejected or edited",
      outcome:
        "Read the reason, correct the draft and send it for a new review. An old decision does not cover a changed plan.",
    })
  const holds: Step[] = []
  const returns: Step[] = []
  if (floor?.materials) {
    holds.push({
      id: "reserve",
      stage: "Reserve",
      lane: "Operator",
      title: "Reserve inputs if needed",
      detail:
        "Open the order from Materials & WIP. A hold protects free stock here without moving it. Issuing uses this order’s hold first.",
      href: "/production/materials",
      access: { production: ["complete"] },
      stockAccess: "site",
    })
    returns.push({
      id: "return",
      stage: "Reconcile",
      lane: "Supervisor",
      title: "Return unused inputs",
      detail:
        "Check unconsumed issues. Return unused units against the original issue at the same location. Ask the operator to release leftover holds before the planner closes the order.",
      href: "/production/materials",
      access: { production: ["return"] },
      stockAccess: "site",
    })
    exceptions.push(
      {
        from: "reserve",
        when: "Count below holds",
        outcome:
          "Recount the stock, identify the orders that hold it and release or reallocate those holds before posting the actual count.",
      },
      {
        from: "return",
        when: "Target reached but still open",
        outcome:
          "Reconcile the remaining inputs, then use Close order. Do not report output twice.",
      },
    )
  }
  const auto = settings.consumption === "backflush"
  const href = "/production/work-orders"
  const output: Step = {
    id: "output",
    stage: "Output",
    lane: "Operator",
    title: "Report the batch",
    detail:
      "Enter good units, scrap and labor at the work order location. Only good units enter finished stock.",
    href,
    access: { production: ["complete"] },
    stockAccess: "site",
  }
  const materials: Step = auto
    ? {
        id: "materials",
        stage: "Posting",
        lane: "CoreDesk",
        title: "Deduct materials",
        detail:
          "The same posting covers good units and scrap, less earlier issues. Check the finished quantity and cost.",
        access: "automatic",
      }
    : {
        id: "materials",
        stage: "Materials",
        lane: "Operator",
        title: "Issue materials",
        detail:
          "Issue enough of every input for good units and scrap before reporting. Check earlier issues first.",
        href,
        access: { production: ["complete"] },
        stockAccess: "site",
      }
  const quality: Step[] = []
  if (floor?.quality) {
    const queue = "/production/quality"
    output.detail =
      "Report all units once, including defects. They stay on hold until inspection and receipt."
    materials.detail = auto
      ? "Only missing inputs are deducted at report. Rework does not consume the recipe again."
      : "Issue enough inputs for the entire batch before reporting it."
    quality.push(
      {
        id: "inspect",
        stage: "Inspection",
        lane: "Inspector",
        title: "Inspect held units",
        detail:
          "Check the order’s standard and record findings by quantity. Neither the reporter nor the repairer can inspect their own work.",
        href: queue,
        access: { production: ["inspect"] },
        stockAccess: "site",
        independentReview: true,
      },
      {
        id: "receive",
        stage: "Receipt",
        lane: "Receiver",
        title: "Receive passed units",
        detail:
          "Post only the passed quantity at the work order location. This is when finished goods become available.",
        href: queue,
        access: { production: ["receive"] },
        stockAccess: "site",
      },
    )
    exceptions.push(
      {
        from: "inspect",
        to: "inspect",
        when: "Repairable defect",
        via: {
          id: "repair",
          stage: "If repairable",
          lane: "Operator",
          title: "Rework and resubmit",
          detail:
            "Record the repair and extra minutes on the same units. Return them for independent inspection.",
          href: queue,
          access: { production: ["work"] },
          stockAccess: "site",
        },
        outcome: "Do not report the same units again.",
      },
      {
        from: "inspect",
        to: "output",
        when: "Rejected units",
        via: {
          id: "dispose",
          stage: "If rejected",
          lane: "Supervisor",
          title: "Dispose of rejects",
          detail: "Document disposal before making replacements. Rejected units never enter stock.",
          href: queue,
          access: { production: ["dispose"] },
          stockAccess: "site",
        },
        outcome:
          "Check replacement materials and repeat any required operations. To finish short, clear all holds and document the reason.",
      },
    )
  }
  return {
    id: "production",
    title: "Production work orders",
    sources: [href],
    summary:
      "This shows the settings for new drafts. Check the execution plan on existing orders. Operators need stock movement access at the order location.",
    steps: [
      ...review,
      {
        id: "release",
        stage: "Release",
        lane: "Planner",
        title: "Release the order",
        detail:
          "Check the draft’s recipe, quantity, location and available materials. An open request is not stock.",
        stockAccess: "site",
        href,
        access: { production: ["write"] },
      },
      ...holds,
      ...(auto ? [...cards, output, materials] : [materials, ...cards, output]),
      ...quality,
      ...returns,
      {
        id: "performance",
        stage: "Review",
        lane: "Production lead",
        title: "Review production performance",
        detail:
          "Compare accepted units, first-pass yield and active time. Finance reconciles receipts, losses and remaining work. HR can compare closed attendance without creating pay.",
        href: "/production/performance",
        access: { production: ["read"] },
        stockAccess: "site",
      },
    ],
    branches: [
      ...exceptions,
      {
        from: "release",
        when: "Missing parts",
        outcome: !modules.purchasing
          ? "Purchasing is off. Review shortages in Planning and arrange supply separately."
          : settings.requestShortagesOnRelease
            ? "Release submits a purchase request for uncovered bought parts. Check existing requests and incoming orders before asking for more."
            : "Review shortages in Planning. Request missing bought parts separately and plan production for made parts.",
      },
      {
        from: "output",
        to: auto ? "output" : "materials",
        when: "Insufficient inputs",
        outcome:
          "The output report stops without adding finished stock. Check quantities, stock location and currencies before retrying.",
      },
      {
        from: "output",
        to: auto ? "output" : "materials",
        when: "Partial batch",
        outcome:
          "Check Still needed for replacement materials after scrap. Earlier issues count toward the next report.",
      },
      {
        from: "release",
        when: "Resuming after a pause",
        outcome:
          "Reopen the original order and check its execution plan. Switching to Basic does not clear earlier reviews, cards or inspection holds. Check receipts before reporting again.",
      },
      {
        from: "release",
        when: "Stop early",
        outcome:
          "Cancel only before consuming materials or posting output. Closing early does not return materials. Review unassigned costs first.",
      },
    ],
    next: { id: "request", detail: "Follow any material request through purchasing." },
  }
}

function jobs({ jobs: settings, modules }: Features): Workflow {
  const branches: Workflow["branches"] = []
  if (settings.depositPercent > 0)
    branches.push({
      from: "start",
      when: "Deposit required",
      outcome: modules.invoicing
        ? "Starting a fixed-price job with a deposit drafts a deposit invoice. Check its status before assuming payment."
        : "Enable Invoicing before starting a job that requires a deposit invoice.",
    })
  if (modules.inventory)
    branches.push({
      from: "materials",
      to: "materials",
      when: "Incorrect issue",
      outcome:
        "Before closing, a job editor with stock movement access at that location can remove the mistaken entry. This restores stock and reverses the cost.",
    })
  branches.push({
    from: "finish",
    when: "Ready to bill",
    outcome: modules.invoicing
      ? "A job manager with invoice write access creates the final draft. Check actual costs and markup for cost-plus jobs, or the agreed price less any valid invoiced deposit for fixed jobs. A draft is not payment."
      : "Invoicing is off. Enable it before creating a final invoice.",
  })
  return {
    id: "jobs",
    title: "Job costing",
    sources: ["/jobs"],
    summary: modules.inventory
      ? "Use Jobs for custom work. Record materials on the job once, not again in Inventory."
      : "Track custom work by stage. Inventory is off, so materials cannot be issued from stock.",
    steps: [
      {
        id: "start",
        stage: "Prepare",
        lane: "Job lead",
        title: "Start the job",
        detail:
          "Check the customer, pricing, currency and stock location. Starting requires job and invoice write access.",
        href: "/jobs",
        access: { job: ["write"], invoice: ["write"] },
      },
      {
        id: "materials",
        stage: "Work",
        lane: "Technician",
        title: modules.inventory ? "Use stock" : "Log the work",
        detail: !modules.inventory
          ? "Record labor and advance the stages in order. Leave handover notes for the next person."
          : "Log labor and stages. Material from stock deducts quantity and adds its issue cost to the job. Check location access and currency.",
        href: "/jobs",
        access: { job: ["log"] },
        stockAccess: modules.inventory ? "move" : undefined,
      },
      {
        id: "finish",
        stage: "Close",
        lane: "Job lead",
        title: "Complete the job",
        detail: settings.requireSignOff
          ? "Review costs, finish the stages and record customer sign-off before completing the job."
          : "Review actual costs and finish all stages before completing the job.",
        href: "/jobs",
        access: { job: ["write"] },
      },
    ],
    branches,
    next: { id: "invoices", detail: "Issue the final invoice and record payment separately." },
  }
}

export function operatingWorkflows(features: Features, floor?: Floor): Workflow[] {
  return [
    ...(features.automation.posJournal ? [posAccounting(features)] : []),
    replenishment(features),
    payroll,
    collections("bookings", features.modules.invoicing),
    collections("memberships", features.modules.invoicing),
    production(features, floor),
    jobs(features),
  ]
}
