import "server-only"
import "./retail"

import { enabledDocuments, notifyApprovers, notifyRequester } from "@templates/approvals"
import { integrationEnabled } from "@templates/core/modules"
import { db } from "@templates/db"
import { member, user } from "@templates/db/schema"
import { dispatchPending, type Event, subscribe } from "@templates/events"
import { settleExpense } from "@templates/expenses"
import { getFeatures } from "@templates/features"
import { registerStockAlerts } from "@templates/inventory"
import { OrderError, orderFromDeal } from "@templates/orders"
import { settleBill } from "@templates/payables"
import { workOrderForLowStock, workOrdersForSalesOrder } from "@templates/production"
import { requestLowStock, settleOrder, settleRequest } from "@templates/purchasing"
import { and, eq } from "drizzle-orm"
import { after } from "next/server"
import { dispatchIntegrations } from "./integrations/delivery"

/**
 * How the modules react to each other. Modules announce events
 * (`@templates/events`); this file is the one place that decides who
 * listens. Each subscriber must be safe to run twice.
 */

/** Never attribute an automated order to an uninvolved owner. */
async function actorFor(e: Event) {
  if (e.actorId) {
    const [u] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .innerJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, e.orgId)))
      .where(eq(user.id, e.actorId))
    if (u) return { orgId: e.orgId, user: u }
  }
  return null
}

async function approvalEnabled(event: Event<"approval.requested" | "approval.decided">) {
  return (await enabledDocuments(event.orgId)).some((type) => type === event.payload.docType)
}

let registered = false

export function registerSubscribers() {
  if (registered) return
  registered = true
  registerStockAlerts()

  // Sales → Orders: a won deal becomes a draft order (one per deal).
  subscribe(
    "orders.from-won-deal",
    "deal.won",
    async (e) => {
      const f = await getFeatures(e.orgId)
      if (!integrationEnabled(f.modules, "crm.orders") || !f.automation.wonDealCreatesOrder) return
      try {
        const actor = await actorFor(e)
        if (actor) await orderFromDeal(actor, e.payload.dealId)
      } catch (err) {
        // The deal was deleted or reopened before this ran: nothing to do.
        if (err instanceof OrderError && (err.status === 404 || err.status === 409)) return
        throw err
      }
    },
    async (e) => {
      const f = await getFeatures(e.orgId)
      return integrationEnabled(f.modules, "crm.orders") && f.automation.wonDealCreatesOrder
    },
  )

  // Approvals: tell approvers something is waiting, and the requester how it went.
  subscribe(
    "approvals.notify-approvers",
    "approval.requested",
    async (e) => {
      await notifyApprovers(e.orgId, e.payload.requestId)
    },
    approvalEnabled,
  )
  subscribe(
    "approvals.notify-requester",
    "approval.decided",
    async (e) => {
      await notifyRequester(e.orgId, e.payload.requestId)
    },
    approvalEnabled,
  )

  // Approvals → Purchasing: approved requests can be ordered; approved orders can be sent.
  subscribe(
    "purchasing.settle-request",
    "approval.decided",
    async (e) => {
      if (e.payload.docType !== "purchase_requisition") return
      await settleRequest(
        e.orgId,
        e.payload.docId,
        e.payload.approved,
        e.actorId,
        e.payload.requestId,
      )
    },
    approvalEnabled,
  )
  subscribe(
    "purchasing.settle-order",
    "approval.decided",
    async (e) => {
      if (e.payload.docType !== "purchase_order") return
      await settleOrder(
        e.orgId,
        e.payload.docId,
        e.payload.approved,
        e.actorId,
        e.payload.requestId,
      )
    },
    approvalEnabled,
  )

  // Approvals → Payables: an approved bill can be paid.
  subscribe(
    "payables.settle-bill",
    "approval.decided",
    async (e) => {
      if (e.payload.docType !== "supplier_bill") return
      await settleBill(e.orgId, e.payload.docId, e.payload.approved, e.actorId, e.payload.requestId)
    },
    approvalEnabled,
  )

  // Inventory → Purchasing: a product at its reorder point joins the automatic purchase request.
  subscribe(
    "purchasing.low-stock-request",
    "stock.low",
    async (e) => {
      if (!integrationEnabled((await getFeatures(e.orgId)).modules, "inventory.purchasing")) return
      await requestLowStock(e.orgId, e.payload.productId)
    },
    async (e) => {
      const f = await getFeatures(e.orgId)
      return (
        integrationEnabled(f.modules, "inventory.purchasing") && f.purchasing.autoRequestOnLowStock
      )
    },
  )

  // Inventory → Production: a product made ahead, at its reorder point, gets a draft work order.
  subscribe(
    "production.low-stock-work-order",
    "stock.low",
    async (e) => {
      if (!integrationEnabled((await getFeatures(e.orgId)).modules, "inventory.production")) return
      await workOrderForLowStock(e.orgId, e.payload.productId)
    },
    async (e) => {
      const f = await getFeatures(e.orgId)
      return (
        integrationEnabled(f.modules, "inventory.production") &&
        f.production.autoWorkOrderOnLowStock
      )
    },
  )

  // Orders → Production: products made to order get draft work orders when the order is confirmed.
  subscribe(
    "production.make-to-order",
    "order.confirmed",
    async (e) => {
      if (!integrationEnabled((await getFeatures(e.orgId)).modules, "orders.production")) return
      await workOrdersForSalesOrder(e.orgId, e.payload.orderId, e.actorId)
    },
    async (e) => {
      const f = await getFeatures(e.orgId)
      return (
        integrationEnabled(f.modules, "orders.production") && f.production.workOrdersFromSalesOrders
      )
    },
  )

  // Approvals → Expenses: an approved expense is posted to the ledger.
  subscribe(
    "expenses.settle",
    "approval.decided",
    async (e) => {
      if (e.payload.docType !== "expense") return
      await settleExpense(
        e.orgId,
        e.payload.docId,
        e.payload.approved,
        e.actorId,
        e.payload.requestId,
      )
    },
    approvalEnabled,
  )
}

/** Runs waiting subscribers for an organization now (before responding). */
export async function flushEvents(orgId: string) {
  registerSubscribers()
  return dispatchPending({ orgId })
}

/** Runs waiting subscribers after the response is sent. */
export function flushEventsLater(orgId: string) {
  registerSubscribers()
  after(async () => {
    try {
      await dispatchPending({ orgId })
      await dispatchIntegrations(orgId)
    } catch (e) {
      console.error("event dispatch failed", e)
    }
  })
}
