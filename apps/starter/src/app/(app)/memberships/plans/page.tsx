import { requirePermission } from "@templates/auth/guards"
import { getMembershipSettings, listPlans } from "@templates/memberships"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { MembershipSettingsForm, PlanForm, PlanRowItem } from "@/components/memberships"

export const metadata: Metadata = { title: "Membership plans" }

export default async function PlansPage() {
  const ctx = await requirePermission({ membership: ["manage"] }).catch(() =>
    redirect("/memberships"),
  )
  const [plans, settings] = await Promise.all([
    listPlans(ctx, { includeArchived: true }),
    getMembershipSettings(ctx),
  ])
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="Membership plans"
        description="What people can sign up for, and how check-ins and reminders work."
      />
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        {plans.length > 0 && (
          <ul aria-label="Existing plans" className="divide-y border-b [overflow-wrap:anywhere]">
            {plans.map((p) => (
              <PlanRowItem key={p.id} plan={p} />
            ))}
          </ul>
        )}
        <h2 className="font-semibold">Add a plan</h2>
        <PlanForm />
      </Card>
      <Card className="grid min-w-0 gap-5 p-4 sm:p-6">
        <h2 className="font-semibold">Check-ins and reminders</h2>
        <MembershipSettingsForm
          initial={{
            timeZone: settings.timeZone,
            checkInCooldownMinutes: settings.checkInCooldownMinutes,
            reminderDays: settings.reminderDays,
          }}
        />
      </Card>
    </div>
  )
}
