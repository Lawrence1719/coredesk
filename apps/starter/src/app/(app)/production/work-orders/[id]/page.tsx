import { can, requirePermission } from "@templates/auth/guards"
import { scopedAccess } from "@templates/db/scope"
import {
  formatMoney,
  formatQuantity,
  getWorkOrder,
  productionOptions,
  SOURCE_LABELS,
} from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import {
  CompleteForm,
  IssueForm,
  WorkOrderActions,
  WorkOrderForm,
  WorkOrderStatusBadge,
} from "@/components/production"
import { RecordDetail } from "@/components/record-detail"
import { currentFeatures } from "@/lib/features"
import { workOrderFlow } from "@/lib/record-workflows"

export const metadata: Metadata = { title: "Work order" }

export default async function WorkOrderPage({ params }: PageProps<"/production/work-orders/[id]">) {
  const { id } = await params
  const { orgId, user } = await requirePermission({ production: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const wo = await getWorkOrder(orgId, id)
  if (!wo) notFound()
  const [canWrite, allowedToComplete, f, options, movement, stockRead] = await Promise.all([
    can({ production: ["write"] }),
    can({ production: ["complete"] }),
    currentFeatures(),
    productionOptions(orgId),
    scopedAccess({ orgId, user }, "inventory.move", wo.locationId),
    scopedAccess({ orgId, user }, "inventory.read", wo.locationId),
  ])
  const canComplete = allowedToComplete && movement.allowed
  const issuedVersion = wo.materials.map((m) => m.id + ":" + m.issuedMilli).join(",")
  const running = wo.status === "released" || wo.status === "in_progress"
  const nothingUsed = wo.materials.every((m) => m.issuedMilli === 0) && wo.producedMilli === 0
  const totalCost = wo.absorbedMaterialCents + wo.labourCostCents + wo.overheadCostCents
  const backflush = f.production.consumption === "backflush"

  return (
    <>
      <Link
        href="/production/work-orders"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Work orders
      </Link>
      <PageHeader
        title={`${wo.number} · ${wo.productName}`}
        description={`${SOURCE_LABELS[wo.source]}${wo.orderNumber ? ` (${wo.orderNumber})` : ""} · at ${wo.locationName} · recipe v${wo.bomVersion}${wo.dueOn ? ` · due ${wo.dueOn}` : ""}`}
        actions={
          <WorkOrderActions
            id={wo.id}
            status={wo.status}
            canWrite={canWrite}
            nothingUsed={nothingUsed}
          />
        }
      />
      <RecordDetail
        workflow={workOrderFlow(wo)}
        type="work_order"
        id={id}
        events={[
          { at: wo.createdAt, label: "Work order created" },
          { at: wo.releasedAt, label: "Released" },
          { at: wo.startedAt, label: "Started" },
          { at: wo.completedAt, label: "Completed" },
          ...wo.completions.map((c) => ({ id: c.id, at: c.createdAt, label: "Output recorded" })),
        ]}
      >
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {formatQuantity(wo.producedMilli, wo.unit)}{" "}
              <span className="text-base font-normal text-muted-foreground">
                of {formatQuantity(wo.quantityMilli, wo.unit)} made
              </span>
            </p>
            <WorkOrderStatusBadge status={wo.status} />
          </div>
          {wo.scrapMilli > 0 && (
            <p className="text-sm text-muted-foreground">
              {formatQuantity(wo.scrapMilli, wo.unit)} scrapped
            </p>
          )}
          {wo.cancelReason && (
            <p className="text-sm text-muted-foreground">Cancelled: {wo.cancelReason}</p>
          )}
          {wo.status === "draft" && canWrite && (
            <WorkOrderForm
              id={wo.id}
              products={options.makeable}
              locations={options.locations}
              initial={{
                productId: wo.productId,
                quantity: String(wo.quantityMilli / 1000),
                locationId: wo.locationId,
                dueOn: wo.dueOn ?? "",
                notes: wo.notes ?? "",
              }}
            />
          )}
        </Card>

        <Card className="grid gap-3 p-5">
          <h2 className="font-semibold">Materials</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4 font-medium">Material</th>
                  <th className="py-2 pr-4 text-right font-medium">Planned</th>
                  <th className="py-2 pr-4 text-right font-medium">Issued</th>
                  {running && <th className="py-2 pr-4 text-right font-medium">Still needed</th>}
                  <th className="py-2 text-right font-medium">On hand here</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {wo.materials.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-4">
                      {m.name} <span className="text-xs text-muted-foreground">{m.sku}</span>
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {formatQuantity(m.requiredMilli, m.unit)}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {formatQuantity(m.issuedMilli, m.unit)}
                    </td>
                    {running && (
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {formatQuantity(m.remainingMilli, m.unit)}
                      </td>
                    )}
                    <td
                      className={`py-2 text-right tabular-nums ${stockRead.allowed && running && m.onHandMilli < m.remainingMilli ? "text-danger" : ""}`}
                    >
                      {stockRead.allowed ? formatQuantity(m.onHandMilli, m.unit) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {wo.materialCostCents > wo.absorbedMaterialCents && (
            <p className="text-sm text-muted-foreground">
              Issued: {formatMoney(wo.materialCostCents, wo.currency)} ·{" "}
              {formatMoney(wo.materialCostCents - wo.absorbedMaterialCents, wo.currency)} not
              assigned to output
            </p>
          )}
          {running && wo.scrapMilli > 0 && (
            <p className="text-sm text-muted-foreground">
              Still needed includes materials to replace scrapped units.
            </p>
          )}
          {running && !backflush && canComplete && (
            <IssueForm key={issuedVersion} id={wo.id} materials={wo.materials} />
          )}
        </Card>

        {running && canComplete && (
          <Card className="grid gap-3 p-5">
            <h2 className="font-semibold">Report output</h2>
            <CompleteForm
              key={wo.producedMilli + ":" + wo.scrapMilli}
              issuedVersion={issuedVersion}
              id={wo.id}
              unit={wo.unit}
              remainingMilli={Math.max(0, wo.quantityMilli - wo.producedMilli)}
              standardMinutes={wo.standardMinutes}
              backflush={backflush}
            />
          </Card>
        )}

        {(wo.completions.length > 0 || totalCost > 0) && (
          <Card className="grid gap-3 p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="font-semibold">Output and cost</h2>
              {wo.producedMilli > 0 && (
                <p className="text-sm">
                  Average{" "}
                  <span className="font-semibold tabular-nums">
                    {formatMoney(Math.round((totalCost * 1000) / wo.producedMilli), wo.currency)}
                  </span>{" "}
                  per {wo.unit}
                </p>
              )}
            </div>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">Materials</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(wo.absorbedMaterialCents, wo.currency)}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">Labour ({wo.labourMinutes} min)</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(wo.labourCostCents, wo.currency)}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-xs text-muted-foreground">Overhead</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(wo.overheadCostCents, wo.currency)}
                </dd>
              </div>
            </dl>
            <ul className="divide-y text-sm">
              {wo.completions.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {formatQuantity(c.quantityMilli, wo.unit)} made
                    {c.scrapMilli > 0 && `, ${formatQuantity(c.scrapMilli, wo.unit)} scrapped`}
                    <span className="text-muted-foreground">
                      {" "}
                      ·{" "}
                      {new Intl.DateTimeFormat("en", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(c.createdAt)}
                      {c.byName && ` · ${c.byName}`}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    {formatMoney(c.unitCostCents, wo.currency)} each
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </RecordDetail>
    </>
  )
}
