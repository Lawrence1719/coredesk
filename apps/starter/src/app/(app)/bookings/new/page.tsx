import { can, requirePermission } from "@templates/auth/guards"
import { getBookingSettings, listResources, listServices, today } from "@templates/bookings"
import { db } from "@templates/db"
import { customer } from "@templates/db/schema"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import { and, asc, eq, ne } from "drizzle-orm"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { StaffBookingForm } from "@/components/bookings"

export const metadata: Metadata = { title: "New booking" }

export default async function NewBookingPage() {
  const ctx = await requirePermission({ booking: ["write"] }).catch(() => redirect("/bookings"))
  const [settings, services, resources, customers] = await Promise.all([
    getBookingSettings(ctx),
    listServices(ctx),
    listResources(ctx),
    db
      .select({
        id: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      })
      .from(customer)
      .where(and(eq(customer.orgId, ctx.orgId), ne(customer.status, "inactive")))
      .orderBy(asc(customer.name))
      .limit(2000),
  ])
  const canSetUp =
    (services.length === 0 || resources.length === 0) && (await can({ booking: ["manage"] }))
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="New booking" />
      {services.length === 0 || resources.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="Bookings aren’t ready yet."
          description="Bookings need a service and someone to book."
          actions={
            canSetUp ? (
              <Link href="/bookings/setup" className="underline underline-offset-4">
                Set up bookings
              </Link>
            ) : (
              <span className="text-muted-foreground">Ask a booking manager to finish setup.</span>
            )
          }
        />
      ) : (
        <Card className="min-w-0 p-4 sm:p-6">
          <StaffBookingForm
            services={services}
            resources={resources}
            customers={customers}
            timeZone={settings.timeZone}
            defaultDay={today(settings.timeZone)}
          />
        </Card>
      )}
    </div>
  )
}
