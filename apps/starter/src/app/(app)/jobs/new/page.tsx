import { requirePermission } from "@templates/auth/guards"
import { jobOptions } from "@templates/jobs"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { JobForm } from "@/components/jobs"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "New job" }

export default async function NewJobPage({ searchParams }: PageProps<"/jobs/new">) {
  const { orgId } = await requirePermission({ job: ["write"] }).catch(() => redirect("/jobs"))
  const [o, f, sp] = await Promise.all([jobOptions(orgId), currentFeatures(), searchParams])
  const preset =
    typeof sp.customer === "string" && o.customers.some((c) => c.id === sp.customer)
      ? sp.customer
      : ""
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="New job"
        description={`It will move through: ${f.jobs.stages.join(" → ")}. Change the stages in Settings → Features.`}
      />
      <Card className="min-w-0 p-4 sm:p-6">
        <JobForm
          id={null}
          customers={o.customers}
          locations={o.locations}
          people={o.people}
          initial={{
            customerId: preset,
            title: "",
            specs: "",
            pricing: f.jobs.pricing,
            quotedPrice: "",
            markupPercent: String(f.jobs.markupPercent),
            currency: f.business.currency,
            estMaterials: "",
            estLabourHours: "",
            estOther: "",
            labourRate: (f.jobs.labourRateCents / 100).toFixed(2),
            depositPercent: String(f.jobs.depositPercent),
            dueOn: "",
            locationId: o.locations.length === 1 ? (o.locations[0]?.id ?? "") : "",
            assignedTo: "",
          }}
        />
      </Card>
    </div>
  )
}
