import { can, requirePermission } from "@templates/auth/guards"
import { scopedAccess } from "@templates/db/scope"
import { formatMoney, formatQuantity, getJob, jobOptions } from "@templates/jobs"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import {
  JobActions,
  JobForm,
  JobStatusBadge,
  LogWork,
  NextStage,
  RemoveCost,
  SignOffForm,
  StageBar,
} from "@/components/jobs"
import { RecordDetail } from "@/components/record-detail"
import { currentFeatures } from "@/lib/features"
import { jobFlow } from "@/lib/record-workflows"

export const metadata: Metadata = { title: "Job" }

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const { id } = await params
  const { orgId, user } = await requirePermission({ job: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const j = await getJob(orgId, id)
  if (!j) notFound()
  const [canWrite, canLog, canManage, canInvoice, canMove, f, o] = await Promise.all([
    can({ job: ["write"] }),
    can({ job: ["log"] }),
    can({ job: ["manage"] }),
    can({ job: ["manage"], invoice: ["write"] }),
    can({ inventory: ["move"] }),
    currentFeatures(),
    jobOptions(orgId),
  ])
  const canUseStock =
    canMove &&
    f.modules.inventory &&
    !!j.locationId &&
    (await scopedAccess({ orgId, user }, "inventory.move", j.locationId)).allowed
  const open = j.status === "in_progress" || j.status === "awaiting_signoff"
  const stagesLeft = j.stages.length - j.stagesDone
  const needsSignOff = f.jobs.requireSignOff && !j.signedOffAt
  const money = (c: number) => formatMoney(c, j.currency)
  const c = j.costing

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Link href="/jobs" className="text-sm text-muted-foreground hover:underline">
        ← Jobs
      </Link>
      <PageHeader
        title={`${j.number} · ${j.title}`}
        description={`For ${j.customerName}${j.dueOn ? ` · due ${j.dueOn}` : ""}${j.assigneeName ? ` · led by ${j.assigneeName}` : ""}`}
        actions={
          <JobActions
            id={j.id}
            status={j.status}
            stagesLeft={stagesLeft}
            canWrite={canWrite}
            canManage={canManage}
            canInvoice={canInvoice}
            invoiced={!!j.finalInvoiceId}
            needsSignOff={needsSignOff}
          />
        }
      />

      <RecordDetail
        workflow={jobFlow(j, f.jobs.requireSignOff)}
        type="job"
        id={id}
        events={[
          { at: j.createdAt, label: "Job created" },
          { at: j.signedOffAt, label: "Signed off" },
          ...j.stageLog.map((s) => ({ id: s.id, at: s.doneAt, label: s.stage, by: s.byName })),
        ]}
      >
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StageBar stages={j.stages} done={j.stagesDone} />
            <JobStatusBadge status={j.status} />
          </div>
          {j.specs && <p className="text-sm whitespace-pre-line">{j.specs}</p>}
          {j.cancelReason && (
            <p className="text-sm text-muted-foreground">Cancelled: {j.cancelReason}</p>
          )}
          {j.status === "in_progress" && stagesLeft > 0 && canLog && (
            <NextStage id={j.id} stage={j.stages[j.stagesDone] ?? ""} />
          )}
          {open && stagesLeft === 0 && needsSignOff && canWrite && (
            <div className="grid gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
              <p className="text-sm font-medium">
                The customer signs off the finished work before it&apos;s completed.
              </p>
              <SignOffForm id={j.id} customerName={j.customerName} />
            </div>
          )}
          {j.signedOffAt && (
            <p className="text-sm">
              Signed off by <span className="font-medium">{j.signedOffBy}</span> on{" "}
              {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(j.signedOffAt)}
              {j.signOffNote && <> · &ldquo;{j.signOffNote}&rdquo;</>}
            </p>
          )}
          {j.stageLog.length > 0 && (
            <ul className="grid gap-1 text-xs text-muted-foreground">
              {j.stageLog.map((s) => (
                <li key={s.id}>
                  ✓ {s.stage} ·{" "}
                  {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(s.doneAt)}
                  {s.byName && ` · ${s.byName}`}
                  {s.note && ` · ${s.note}`}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {canManage && (
          <Card className="grid gap-3 p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="font-semibold">Estimate against actual</h2>
              <p className="text-sm">
                {j.pricing === "fixed" ? "Fixed price" : `Cost plus ${j.markupPercent}%`}{" "}
                <span className="font-semibold tabular-nums">{money(c.price)}</span> · margin{" "}
                <span
                  className={`font-semibold tabular-nums ${c.margin < 0 ? "text-danger" : "text-success"}`}
                >
                  {money(c.margin)} ({c.marginPercent}%)
                </span>
              </p>
            </div>
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium" />
                  <th className="py-2 text-right font-medium">Estimate</th>
                  <th className="py-2 text-right font-medium">Actual</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(
                  [
                    ["Materials", c.estimate.materials, c.actual.materials],
                    [
                      `Labour (${(j.estLabourMinutes / 60).toFixed(1)} h est., ${(j.labourMinutes / 60).toFixed(1)} h so far)`,
                      c.estimate.labour,
                      c.actual.labour,
                    ],
                    ["Other", c.estimate.other, c.actual.other],
                  ] as const
                ).map(([label, est, act]) => (
                  <tr key={label}>
                    <td className="py-2">{label}</td>
                    <td className="py-2 text-right tabular-nums">{money(est)}</td>
                    <td
                      className={`py-2 text-right tabular-nums ${act > est && est > 0 ? "text-danger" : ""}`}
                    >
                      {money(act)}
                    </td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="py-2">Total cost</td>
                  <td className="py-2 text-right tabular-nums">{money(c.estimate.total)}</td>
                  <td
                    className={`py-2 text-right tabular-nums ${c.overEstimate ? "text-danger" : ""}`}
                  >
                    {money(c.actual.total)}
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="flex flex-wrap gap-3 text-sm">
              {j.quote && (
                <Link href={`/invoices/${j.quote.id}`} className="underline underline-offset-2">
                  Quote {j.quote.number ?? "(draft)"}
                </Link>
              )}
              {j.depositInvoice && (
                <Link
                  href={`/invoices/${j.depositInvoice.id}`}
                  className="underline underline-offset-2"
                >
                  Deposit invoice {j.depositInvoice.number ?? "(draft)"} ·{" "}
                  {money(j.depositInvoice.totalCents)}
                </Link>
              )}
              {j.finalInvoice && (
                <Link
                  href={`/invoices/${j.finalInvoice.id}`}
                  className="underline underline-offset-2"
                >
                  Final invoice {j.finalInvoice.number ?? "(draft)"} ·{" "}
                  {money(j.finalInvoice.totalCents)}
                </Link>
              )}
            </div>
          </Card>
        )}

        {(open || j.costs.length > 0) && (
          <Card className="grid gap-4 p-5">
            <h2 className="font-semibold">Work and materials</h2>
            {open && canLog && (
              <LogWork
                id={j.id}
                materials={canUseStock ? o.materials.filter((m) => m.currency === j.currency) : []}
                people={o.people}
                hasLocation={canUseStock}
                canOther={canWrite}
              />
            )}
            {j.costs.length > 0 && (
              <ul className="divide-y text-sm">
                {j.costs.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{x.description}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {x.incurredOn}
                        {x.kind === "labour" &&
                          ` · ${x.minutes} min${x.workerName ? ` · ${x.workerName}` : ""}`}
                        {x.kind === "material" &&
                          x.quantityMilli !== null &&
                          ` · ${formatQuantity(x.quantityMilli, x.unit ?? "")} from stock`}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {canManage && <span className="tabular-nums">{money(x.amountCents)}</span>}
                      {open && canWrite && (x.kind !== "material" || canUseStock) && (
                        <RemoveCost id={x.id} />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {canWrite && !["completed", "cancelled"].includes(j.status) && (
          <Card className="grid gap-4 p-5">
            <h2 className="font-semibold">Details</h2>
            <JobForm
              id={j.id}
              customers={o.customers}
              locations={o.locations}
              people={o.people}
              priceLocked={!!(j.depositInvoiceId || j.finalInvoiceId)}
              initial={{
                customerId: j.customerId,
                title: j.title,
                specs: j.specs ?? "",
                pricing: j.pricing,
                quotedPrice: (j.quotedPriceCents / 100).toFixed(2),
                markupPercent: String(j.markupPercent),
                currency: j.currency,
                estMaterials: (j.estMaterialsCents / 100).toFixed(2),
                estLabourHours: String(j.estLabourMinutes / 60),
                estOther: (j.estOtherCents / 100).toFixed(2),
                labourRate: (j.labourRateCents / 100).toFixed(2),
                depositPercent: String(j.depositPercent),
                dueOn: j.dueOn ?? "",
                locationId: j.locationId ?? "",
                assignedTo: j.assignedTo ?? "",
              }}
            />
          </Card>
        )}
      </RecordDetail>
    </div>
  )
}
