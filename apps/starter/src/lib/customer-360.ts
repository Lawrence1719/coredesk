import "server-only"

import { db } from "@templates/db"
import { booking, bookingService, posSale, salesOrder } from "@templates/db/schema"
import { siteFilter } from "@templates/db/scope"
import { customerMoney } from "@templates/ledger"
import { customerMemberships } from "@templates/memberships"
import { and, desc, eq } from "drizzle-orm"

/**
 * Everything one customer has done across the business, for their CRM page:
 * money paid (from the ledger), membership, bookings, till purchases and
 * orders. Each part is included only when the viewer may see that module.
 */
export async function customer360(
  ctx: { orgId: string; user: { id: string } },
  customerId: string,
  can: { money: boolean; memberships: boolean; bookings: boolean; pos: boolean; orders: boolean },
) {
  const { orgId } = ctx
  const [money, memberships, bookings, sales, orders] = await Promise.all([
    can.money ? customerMoney(orgId, customerId) : null,
    can.memberships ? customerMemberships({ orgId }, customerId) : [],
    can.bookings
      ? db
          .select({
            id: booking.id,
            startsAt: booking.startsAt,
            status: booking.status,
            service: bookingService.name,
          })
          .from(booking)
          .innerJoin(bookingService, eq(bookingService.id, booking.serviceId))
          .where(and(eq(booking.orgId, orgId), eq(booking.customerId, customerId)))
          .orderBy(desc(booking.startsAt))
          .limit(5)
      : [],
    can.pos
      ? db
          .select({
            id: posSale.id,
            number: posSale.number,
            createdAt: posSale.createdAt,
            totalCents: posSale.totalCents,
            currency: posSale.currency,
          })
          .from(posSale)
          .where(
            and(
              eq(posSale.orgId, orgId),
              eq(posSale.customerId, customerId),
              siteFilter(ctx, "pos.read", posSale.registerId),
            ),
          )
          .orderBy(desc(posSale.createdAt))
          .limit(5)
      : [],
    can.orders
      ? db
          .select({
            id: salesOrder.id,
            number: salesOrder.number,
            status: salesOrder.status,
            totalCents: salesOrder.totalCents,
            currency: salesOrder.currency,
          })
          .from(salesOrder)
          .where(and(eq(salesOrder.orgId, orgId), eq(salesOrder.customerId, customerId)))
          .orderBy(desc(salesOrder.createdAt))
          .limit(5)
      : [],
  ])
  return { money, memberships, bookings, sales, orders }
}
