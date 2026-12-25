import "server-only"

import {
  product,
  purchaseOrder,
  purchaseOrderLine,
  purchaseRequisition,
  purchaseRequisitionLine,
  stockLevel,
} from "@templates/db/schema"
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm"
import type { Db, Tx } from "./shared"

/** Automatic requests share one draft per business. Serialize the read/decide/write
 * sequence with production planning, even before that draft exists. */
export async function lockReplenishment(tx: Tx, orgId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${"replenishment:" + orgId},0))`,
  )
}

/** Read all three totals in one snapshot. A line moves from request to PO to
 * stock; it must never count twice or disappear halfway through a conversion. */
export async function supplyForProducts(t: Db, orgId: string, ids: string[]) {
  const stock = t
    .select({
      id: stockLevel.productId,
      qty: sql`sum(${stockLevel.quantityMilli})`.as("stock_qty"),
    })
    .from(stockLevel)
    .where(and(eq(stockLevel.orgId, orgId), inArray(stockLevel.productId, ids)))
    .groupBy(stockLevel.productId)
    .as("stock")

  const requests = t
    .select({
      id: purchaseRequisitionLine.productId,
      qty: sql`sum(${purchaseRequisitionLine.quantityMilli})`.as("request_qty"),
    })
    .from(purchaseRequisitionLine)
    .innerJoin(
      purchaseRequisition,
      eq(purchaseRequisition.id, purchaseRequisitionLine.requisitionId),
    )
    .leftJoin(
      purchaseOrderLine,
      eq(purchaseOrderLine.requisitionLineId, purchaseRequisitionLine.id),
    )
    .where(
      and(
        eq(purchaseRequisition.orgId, orgId),
        inArray(purchaseRequisitionLine.productId, ids),
        inArray(purchaseRequisition.status, ["draft", "submitted", "approved"]),
        isNull(purchaseOrderLine.id),
      ),
    )
    .groupBy(purchaseRequisitionLine.productId)
    .as("requests")

  const orders = t
    .select({
      id: purchaseOrderLine.productId,
      qty: sql`sum(greatest(${purchaseOrderLine.quantityMilli} - ${purchaseOrderLine.acceptedMilli},0))`.as(
        "order_qty",
      ),
    })
    .from(purchaseOrderLine)
    .innerJoin(purchaseOrder, eq(purchaseOrder.id, purchaseOrderLine.purchaseOrderId))
    .where(
      and(
        eq(purchaseOrder.orgId, orgId),
        inArray(purchaseOrderLine.productId, ids),
        notInArray(purchaseOrder.status, ["received", "closed", "cancelled"]),
      ),
    )
    .groupBy(purchaseOrderLine.productId)
    .as("orders")

  return t
    .select({
      product,
      onHandMilli: sql<number>`coalesce(${stock.qty},0)`.mapWith(Number),
      requestedMilli: sql<number>`coalesce(${requests.qty},0)`.mapWith(Number),
      onOrderMilli: sql<number>`coalesce(${orders.qty},0)`.mapWith(Number),
    })
    .from(product)
    .leftJoin(stock, eq(stock.id, product.id))
    .leftJoin(requests, eq(requests.id, product.id))
    .leftJoin(orders, eq(orders.id, product.id))
    .where(and(eq(product.orgId, orgId), inArray(product.id, ids)))
}
