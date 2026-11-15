import "server-only"

import { notifyApprovers, notifyRequester } from "@templates/approvals"
import { db } from "@templates/db"
import { member, user } from "@templates/db/schema"
import { dispatchPending, type Event, subscribe } from "@templates/events"
import { settleExpense } from "@templates/expenses"
import { getFeatures } from "@templates/features"
import { OrderError, orderFromDeal } from "@templates/orders"
import { settleBill } from "@templates/payables"
import { workOrderForLowStock, workOrdersForSalesOrder } from "@templates/production"
import { requestLowStock, settleOrder, settleRequest } from "@templates/purchasing"
import { and, asc, eq } from "drizzle-orm"
import { after } from "next/server"

/**
 * How the modules react to each other. Modules announce events
 * (`@templates/events`); this file is the one place that decides who
 * listens. Each subscriber must be safe to run twice.
 */

/** Acts as the person who caused the event, or the first owner if they're gone. */
async function actorFor(e: Event) {
  if (e.actorId) {
    const [u] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .innerJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, e.orgId)))
      .where(eq(user.id, e.actorId))
    if (u) return { orgId: e.orgId, user: u }
  }
  const [o] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, e.orgId), eq(member.role, "owner")))
    .orderBy(asc(member.createdAt))
    .limit(1)
  if (!o) throw new Error("organization has no owner")
  return { orgId: e.orgId, user: o }
}

let registered = false

export function registerSubscribers() {
  if (registered) return
  registered = true

  // Sales → Orders: a won deal becomes a draft order (one per deal).
  subscribe("orders.from-won-deal", "deal.won", async (e) => {
    const f = await getFeatures(e.orgId)
    if (!f.modules.orders || !f.automation.wonDealCreatesOrder) return
    try {
      await orderFromDeal(await actorFor(e), e.payload.dealId)
    } catch (err) {
      // The deal was deleted or reopened before this ran: nothing to do.
      if (err instanceof OrderError && (err.status === 404 || err.status === 409)) return
      throw err
    }
  })

  // Approvals: tell approvers something is waiting, and the requester how it went.
  subscribe("approvals.notify-approvers", "approval.requested", async (e) => {
    await notifyApprovers(e.orgId, e.payload.requestId)
  })
  subscribe("approvals.notify-requester", "approval.decided", async (e) => {
    await notifyRequester(e.orgId, e.payload.requestId)
  })

  // Approvals → Purchasing: approved requests can be ordered; approved orders can be sent.
  subscribe("purchasing.settle-request", "approval.decided", async (e) => {
    if (e.payload.docType !== "purchase_requisition") return
    await settleRequest(e.orgId, e.payload.docId, e.payload.approved, e.actorId)
  })
  subscribe("purchasing.settle-order", "approval.decided", async (e) => {
    if (e.payload.docType !== "purchase_order") return
    await settleOrder(e.orgId, e.payload.docId, e.payload.approved, e.actorId)
  })

  // Approvals → Payables: an approved bill can be paid.
  subscribe("payables.settle-bill", "approval.decided", async (e) => {
    if (e.payload.docType !== "supplier_bill") return
    await settleBill(e.orgId, e.payload.docId, e.payload.approved, e.actorId)
  })

  // Inventory → Purchasing: a product at its reorder point joins the automatic purchase request.
  subscribe("purchasing.low-stock-request", "stock.low", async (e) => {
    await requestLowStock(e.orgId, e.payload.productId)
  })

  // Inventory → Production: a product made ahead, at its reorder point, gets a draft work order.
  subscribe("production.low-stock-work-order", "stock.low", async (e) => {
    await workOrderForLowStock(e.orgId, e.payload.productId)
  })

  // Orders → Production: products made to order get draft work orders when the order is confirmed.
  subscribe("production.make-to-order", "order.confirmed", async (e) => {
    await workOrdersForSalesOrder(e.orgId, e.payload.orderId, e.actorId)
  })

  // Approvals → Expenses: an approved expense is posted to the ledger.
  subscribe("expenses.settle", "approval.decided", async (e) => {
    if (e.payload.docType !== "expense") return
    await settleExpense(e.orgId, e.payload.docId, e.payload.approved, e.actorId)
  })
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
    } catch (e) {
      console.error("event dispatch failed", e)
    }
  })
}
