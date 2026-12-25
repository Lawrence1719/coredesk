import { can } from "@templates/auth/guards"
import { qualityRegister } from "@templates/production"
import { PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import { redirect } from "next/navigation"
import { QualityBatch } from "@/components/quality"
import { deskAccess } from "@/lib/desk-access"

export const metadata = { title: "Quality control" }

export default async function QualityPage() {
  const desk = await deskAccess()
  if (!desk.allowed.includes("/production/quality")) redirect("/dashboard")
  const canCost = await can({ production: ["cost"] })
  const [rows, inspect, work, dispose, receive] = await Promise.all([
    qualityRegister(desk),
    can({ production: ["inspect"] }),
    can({ production: ["work"] }),
    can({ production: ["dispose"] }),
    can({ production: ["receive"] }),
  ])
  return (
    <>
      <PageHeader
        title="Quality control"
        description="Review held output by batch. Only passed units received into Inventory are available for sale."
      />
      {!desk.features.modules.inventory && (
        <p role="status">Turn Inventory back on to process held output.</p>
      )}
      {rows.length ? (
        <div className="grid min-w-0 gap-4">
          {rows.map((row) => (
            <QualityBatch
              key={row.id + ":" + row.revision}
              row={{
                ...row,
                costCents: undefined,
                balanceCents: canCost ? row.balanceCents : null,
              }}
              org={desk.orgId}
              rights={{ inspect, work, dispose, receive }}
              enabled={desk.features.modules.inventory}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No output on hold"
          description="Batches appear here when an operator reports output on an order that requires final inspection."
        />
      )}
    </>
  )
}
