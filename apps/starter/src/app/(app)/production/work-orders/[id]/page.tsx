import { can, requirePermission } from "@coredesk/auth/guards"
import { scopedAccess } from "@coredesk/db/scope"
import {
  formatMoney,
  formatQuantity,
  getWorkOrder,
  jobCards,
  materialRegister,
  orderPlan,
  productionOptions,
  productionReport,
  qualityRegister,
  SOURCE_LABELS,
} from "@coredesk/production"
import { Card, PageHeader } from "@coredesk/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { MaterialControl } from "@/components/material-control"
import {
  CompleteForm,
  IssueForm,
  WorkOrderActions,
  WorkOrderForm,
  WorkOrderStatusBadge,
} from "@/components/production"
import { QRLabel } from "@/components/qr-label"
import { RecordDetail } from "@/components/record-detail"
import { CardList, DraftControls } from "@/components/shop-floor"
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
    productionOptions(orgId, user),
    scopedAccess({ orgId, user }, "inventory.move", wo.locationId),
    scopedAccess({ orgId, user }, "inventory.read", wo.locationId),
  ])
  if (wo.policyVersion && !movement.allowed) notFound()
  const plan = wo.policyVersion ? await orderPlan({ orgId, user }, id) : null
  const report =
    wo.releasedAt && movement.allowed
      ? (await productionReport({ orgId, user }, { order: id }))[0]
      : undefined
  const effort = report?.effort
  const approved = effort?.status === "approved" ? effort : null
  const canCost = !!report?.cost
  const canSchedule =
    plan?.equipment &&
    (wo.status === "released" || wo.status === "in_progress") &&
    (await can({ production: ["schedule"] }))
  const cards = plan?.cards && wo.releasedAt ? await jobCards({ orgId, user }, id) : []
  const needsRoute = plan?.cards && !plan.routeVersion
  const needsReview = plan?.review && !plan.approved
  const canComplete = allowedToComplete && movement.allowed && (!plan || f.modules.inventory)
  const lines = plan?.materials ? await materialRegister({ orgId, user }, id) : []
  const canReturn =
    !!plan?.materials &&
    movement.allowed &&
    f.modules.inventory &&
    (await can({ production: ["return"] }))
  const unsettled = lines.some((m) => m.reservedMilli || m.wipMilli)
  const history = plan?.standard ? await qualityRegister({ orgId, user }, id) : []
  const targetMet = !!plan?.materials && wo.producedMilli + wo.heldMilli >= wo.quantityMilli
  const materials = wo.materials.map((m) => {
    const line = lines.find((r) => r.materialId === m.id)
    return line
      ? { ...m, revision: line.revision, onHandMilli: line.freeMilli + line.reservedMilli }
      : m
  })
  const issuedVersion = materials
    .map((m) => m.id + ":" + m.issuedMilli + ":" + ("revision" in m ? m.revision : ""))
    .join(",")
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
          <div className="flex flex-wrap gap-2">
            <QRLabel name={wo.productName} reference={wo.number} value={"CD:WO:" + wo.id} />
            <WorkOrderActions
              id={wo.id}
              status={wo.status}
              canWrite={canWrite && movement.allowed}
              canRelease={!needsRoute && !needsReview && (!plan || f.modules.inventory)}
              targetMet={targetMet}
              quality={!!plan?.standard}
              canClose={!wo.heldMilli && !unsettled && (plan?.canClose ?? true)}
              nothingUsed={!unsettled && nothingUsed && (plan?.canClose ?? true)}
            />
          </div>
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
                of {formatQuantity(wo.quantityMilli, wo.unit)}{" "}
                {plan?.standard ? "received" : "made"}
              </span>
            </p>
            <WorkOrderStatusBadge status={wo.status} />
          </div>
          {wo.scrapMilli > 0 && (
            <p className="text-sm text-muted-foreground">
              {formatQuantity(wo.scrapMilli, wo.unit)} scrapped
            </p>
          )}
          {wo.shortReason && (
            <p className="text-sm wrap-anywhere">Closed short: {wo.shortReason}</p>
          )}
          {wo.cancelReason && (
            <p className="text-sm text-muted-foreground">Cancelled: {wo.cancelReason}</p>
          )}
          {report && (
            <Link
              className="text-sm underline underline-offset-4"
              href={"/production/performance?order=" + id}
            >
              View performance{canCost ? " and costs" : ""}
            </Link>
          )}
          {plan && (
            <div className="grid gap-2 border-t pt-4 text-sm">
              <h2 className="font-semibold">Execution plan · v{plan.version}</h2>
              {plan.equipment && (
                <p>
                  Machine bookings required. Schedule each job card before starting work.{" "}
                  {canSchedule && (
                    <Link href="/production/schedule" className="underline">
                      Open schedule
                    </Link>
                  )}
                </p>
              )}
              {plan.standard && (
                <div className="grid gap-1 wrap-anywhere">
                  <p>Final inspection: {plan.standard}</p>
                  {running && (
                    <p>
                      {formatQuantity(wo.heldMilli, wo.unit)} on hold ·{" "}
                      <Link className="underline" href="/production/quality">
                        Open quality control
                      </Link>
                    </p>
                  )}
                </div>
              )}
              {plan.materials && (
                <p>Material tracking is on. Reservations apply only at {wo.locationName}.</p>
              )}
              {plan.cards &&
                (needsRoute ? (
                  <p>
                    Publish a route in Production setup for recipe v{wo.bomVersion} at{" "}
                    {wo.locationName}, then apply it here.
                  </p>
                ) : (
                  <p>
                    Route v{plan.routeVersion}: {plan.steps.join(" → ")}
                  </p>
                ))}
              {plan.review && (
                <p>
                  {plan.approved
                    ? "Release approved."
                    : plan.status === "pending"
                      ? "Waiting for independent review in Approvals."
                      : plan.status === "rejected"
                        ? "Review rejected: " + plan.note
                        : "Independent review required before release."}
                </p>
              )}
              {!f.modules.inventory && (
                <p>Inventory must be enabled to release or post this order.</p>
              )}
              {wo.status === "draft" && canWrite && (
                <DraftControls
                  key={plan.revision}
                  org={orgId}
                  id={id}
                  revision={plan.revision}
                  route={plan.cards}
                  request={!!needsReview && !needsRoute && plan.status !== "pending"}
                />
              )}
            </div>
          )}
          {wo.status === "draft" && canWrite && movement.allowed && (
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

        {cards.length > 0 && (
          <section className="grid min-w-0 gap-3">
            <h2 className="font-semibold">Job cards</h2>
            <CardList cards={cards} org={orgId} active={running} />
          </section>
        )}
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
                  <th className="py-2 text-right font-medium">
                    {plan?.materials ? "Available to order" : "On hand here"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {materials.map((m) => (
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
          {canCost && wo.materialCostCents > wo.absorbedMaterialCents && (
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
          {plan?.materials && wo.status !== "draft" && (
            <MaterialControl
              org={orgId}
              lines={lines.map((line) => ({
                ...line,
                wipCents: canCost ? line.wipCents : null,
                lots: line.lots.map(({ id, available, createdAt, cents }) => ({
                  id,
                  available,
                  createdAt,
                  cents: canCost ? cents : null,
                })),
              }))}
              canReserve={running && canComplete && !targetMet}
              canReturn={running && canReturn}
            />
          )}
          {running && unsettled && (
            <p className="text-sm text-muted-foreground">
              Before closing, release any remaining holds and return unused inputs.
            </p>
          )}
          {running && !targetMet && !backflush && canComplete && (
            <IssueForm key={issuedVersion} id={wo.id} materials={materials} />
          )}
        </Card>

        {running && !targetMet && canComplete && (
          <Card className="grid gap-3 p-5">
            <h2 className="font-semibold">Report output</h2>
            {plan?.cards && (
              <p className="text-sm text-muted-foreground">
                {formatQuantity(plan.ready, wo.unit)} available from the final operation, including
                scrap.{" "}
                {approved
                  ? `Report exactly ${formatQuantity(approved.qty, wo.unit)} with ${approved.minutes} approved minutes. These replace recipe time.`
                  : effort?.status === "pending"
                    ? "Waiting for time review in Approvals."
                    : "Enter minutes or use the recipe. To use card time, request a review in Performance first."}
              </p>
            )}
            {effort?.status !== "pending" && (!plan?.cards || plan.ready > 0) && (
              <CompleteForm
                approvedVersion={approved?.version}
                quality={!!plan?.standard}
                key={
                  wo.heldMilli + ":" + wo.producedMilli + ":" + wo.scrapMilli + ":" + plan?.ready
                }
                issuedVersion={issuedVersion}
                id={wo.id}
                unit={wo.unit}
                remainingMilli={
                  plan?.cards
                    ? plan.ready
                    : Math.max(0, wo.quantityMilli - wo.producedMilli - wo.heldMilli)
                }
                standardMinutes={wo.standardMinutes}
                backflush={backflush}
              />
            )}
          </Card>
        )}

        {history.length > 0 && (
          <Card className="grid min-w-0 gap-3 p-5">
            <h2 className="font-semibold">Quality history</h2>
            <p className="text-sm text-muted-foreground">
              Batch values follow the same units through each step. Only receipts add stock.
            </p>
            <ol className="divide-y text-sm">
              {history.map((r) => (
                <li className="grid gap-1 py-3 wrap-anywhere" key={r.id}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong className="font-medium">
                      {
                        {
                          hold: "Held",
                          pass: "Passed",
                          repair: "Repaired",
                          rework: "Sent for rework",
                          reject: "Rejected",
                          dispose: "Disposed",
                          receive: "Received",
                        }[r.kind]
                      }{" "}
                      · {formatQuantity(r.quantityMilli, r.unit)}
                      {r.minutes > 0 && " · " + r.minutes + " min"}
                    </strong>
                    {canCost && (
                      <span className="tabular-nums">{formatMoney(r.costCents, r.currency)}</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Batch {r.completionId.slice(0, 8)} · {r.actor} ·{" "}
                    {new Date(r.createdAt).toLocaleString("en")}
                  </p>
                  {r.note && <p>{r.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        )}
        {(wo.completions.length > 0 || totalCost > 0) && (
          <Card className="grid gap-3 p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="font-semibold">Output{canCost ? " and cost" : ""}</h2>
              {report?.cost && wo.producedMilli > 0 && (
                <p className="text-sm">
                  Average{" "}
                  <span className="font-semibold tabular-nums">
                    {formatMoney(
                      Math.round((report.cost.accepted * 1000) / wo.producedMilli),
                      wo.currency,
                    )}
                  </span>{" "}
                  per {wo.unit}
                </p>
              )}
            </div>
            {canCost && (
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
            )}
            <ul className="divide-y text-sm">
              {wo.completions.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {formatQuantity(c.quantityMilli, wo.unit)}{" "}
                    {plan?.standard ? "reported" : "made"}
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
                  {c.effortVersion && <span>{c.labourMinutes} approved min</span>}
                  {canCost && c.quantityMilli > 0 && (
                    <span className="tabular-nums">
                      {formatMoney(c.unitCostCents, wo.currency)} each
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </RecordDetail>
    </>
  )
}
