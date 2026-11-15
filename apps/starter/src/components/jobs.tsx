"use client"

import { CURRENCIES, type JobStatus, STATUS_LABELS } from "@templates/jobs/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { confirm, prompt } from "@templates/ui/confirm"
import { ErrorText } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  addOtherCostAction,
  advanceStageAction,
  cancelJobAction,
  completeJobAction,
  createJobAction,
  deleteJobAction,
  invoiceJobAction,
  type JobResult,
  jobFromQuoteAction,
  logLabourAction,
  removeCostAction,
  signOffAction,
  startJobAction,
  updateJobAction,
  useMaterialAction,
} from "@/app/actions/jobs"
import { Choice, Input } from "./fields"

type Option = { id: string; name: string }
type Currency = (typeof CURRENCIES)[number]

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [result, setResult] = useState<JobResult | null>(null)
  const submit = (fn: () => Promise<JobResult>, onOk?: () => void) =>
    start(async () => {
      let r: Awaited<ReturnType<typeof fn>>
      try {
        r = await fn()
      } catch (e) {
        // A crash or a dropped connection: say so instead of breaking the page.
        toast.error(e)
        return
      }
      setResult(r)
      if (r.ok) {
        onOk?.()
        router.refresh()
      }
    })
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {}
  const formError = result && !result.ok ? result.error : null
  return { pending, submit, errors, formError, ok: !!result?.ok }
}

const todayLocal = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())

const TONE: Record<JobStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  in_progress: "bg-primary/10 text-primary",
  awaiting_signoff: "bg-warning/15 text-warning-foreground",
  completed: "bg-success/15 text-success",
  cancelled: "bg-muted text-muted-foreground",
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}

/** Stage progress: done, current, still to come. */
export function StageBar({ stages, done }: { stages: string[]; done: number }) {
  return (
    <ol className="flex flex-wrap gap-1.5 text-xs" aria-label="Stages">
      {stages.map((s, i) => (
        <li
          key={`${i}-${s}`}
          aria-current={i === done ? "step" : undefined}
          className={cn(
            "rounded-full border px-2.5 py-1",
            i < done && "border-success/40 bg-success/10 text-success",
            i === done && "border-primary font-medium",
            i > done && "text-muted-foreground",
          )}
        >
          {i < done ? "✓ " : ""}
          {s}
        </li>
      ))}
    </ol>
  )
}

export type JobValues = {
  customerId: string
  title: string
  specs: string
  pricing: "fixed" | "cost_plus"
  quotedPrice: string
  markupPercent: string
  currency: string
  estMaterials: string
  estLabourHours: string
  estOther: string
  labourRate: string
  depositPercent: string
  dueOn: string
  locationId: string
  assignedTo: string
}

export function JobForm({
  id,
  initial,
  customers,
  locations,
  people,
  priceLocked,
}: {
  id: string | null
  initial: JobValues
  customers: Option[]
  locations: Option[]
  people: Option[]
  priceLocked?: boolean
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  const [pricing, setPricing] = useState(initial.pricing)
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        const input = {
          customerId: s("customerId") || initial.customerId,
          title: s("title"),
          specs: s("specs"),
          pricing,
          quotedPrice: s("quotedPrice") || initial.quotedPrice,
          markupPercent: s("markupPercent") || initial.markupPercent,
          currency: (s("currency") || initial.currency) as Currency,
          estMaterials: s("estMaterials"),
          estLabourHours: s("estLabourHours"),
          estOther: s("estOther"),
          labourRate: s("labourRate"),
          depositPercent: s("depositPercent"),
          dueOn: s("dueOn"),
          locationId: s("locationId"),
          assignedTo: s("assignedTo"),
        }
        submit(() => (id ? updateJobAction(id, input) : createJobAction(input)))
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="Job"
          name="title"
          defaultValue={initial.title}
          maxLength={200}
          error={errors.title}
          className="sm:col-span-2"
        />
        <Choice
          label="Customer"
          name="customerId"
          defaultValue={initial.customerId}
          error={errors.customerId}
          className="sm:col-span-2"
        >
          <option value="">Choose a customer…</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Choice>
        <label className="grid gap-1.5 text-sm sm:col-span-2 lg:col-span-4">
          <span className="font-medium">What they want</span>
          <textarea
            name="specs"
            rows={3}
            maxLength={5000}
            defaultValue={initial.specs}
            placeholder="Sizes, materials, finish, where it goes…"
            className="rounded-md border bg-transparent px-3 py-2 text-sm"
          />
        </label>
        <Input
          label="Due"
          name="dueOn"
          type="date"
          defaultValue={initial.dueOn}
          error={errors.dueOn}
        />
        <Choice
          label="Materials from"
          name="locationId"
          defaultValue={initial.locationId}
          error={errors.locationId}
        >
          <option value="">Not from stock</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <Choice
          label="Led by"
          name="assignedTo"
          defaultValue={initial.assignedTo}
          error={errors.assignedTo}
          className="sm:col-span-2"
        >
          <option value="">No one yet</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Choice>
      </div>
      <fieldset className="grid gap-3 rounded-lg border p-3" disabled={priceLocked}>
        <legend className="px-1 text-sm font-medium">
          Price{priceLocked ? " (fixed: invoiced)" : ""}
        </legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Choice
            label="Bill"
            value={pricing}
            onChange={(e) => setPricing(e.target.value as "fixed" | "cost_plus")}
          >
            <option value="fixed">A fixed price</option>
            <option value="cost_plus">Cost plus markup</option>
          </Choice>
          {pricing === "fixed" ? (
            <>
              <Input
                label="Price"
                name="quotedPrice"
                inputMode="decimal"
                defaultValue={initial.quotedPrice}
                error={errors.quotedPrice}
              />
              <Input
                label="Deposit (%)"
                name="depositPercent"
                inputMode="numeric"
                defaultValue={initial.depositPercent}
                error={errors.depositPercent}
              />
            </>
          ) : (
            <Input
              label="Markup (%)"
              name="markupPercent"
              inputMode="numeric"
              defaultValue={initial.markupPercent}
              error={errors.markupPercent}
            />
          )}
          <Choice label="Currency" name="currency" defaultValue={initial.currency}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </div>
      </fieldset>
      <fieldset className="grid gap-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Estimate</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="Materials"
            name="estMaterials"
            inputMode="decimal"
            defaultValue={initial.estMaterials}
            error={errors.estMaterials}
          />
          <Input
            label="Labour (hours)"
            name="estLabourHours"
            inputMode="decimal"
            defaultValue={initial.estLabourHours}
            error={errors.estLabourHours}
          />
          <Input
            label="Labour per hour"
            name="labourRate"
            inputMode="decimal"
            defaultValue={initial.labourRate}
            error={errors.labourRate}
          />
          <Input
            label="Other"
            name="estOther"
            inputMode="decimal"
            defaultValue={initial.estOther}
            error={errors.estOther}
          />
        </div>
      </fieldset>
      <ErrorText>
        {Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      </ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{id ? "Save" : "Create job"}</Button>
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </form>
  )
}

export function JobActions({
  id,
  status,
  stagesLeft,
  canWrite,
  canManage,
  canInvoice,
  invoiced,
  needsSignOff,
}: {
  id: string
  status: JobStatus
  stagesLeft: number
  canWrite: boolean
  canManage: boolean
  canInvoice: boolean
  invoiced: boolean
  needsSignOff: boolean
}) {
  const { pending, submit, formError } = useAction()
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {canWrite && status === "draft" && (
          <Button disabled={pending} onClick={() => submit(() => startJobAction(id))}>
            Start the job
          </Button>
        )}
        {canWrite &&
          (status === "in_progress" || status === "awaiting_signoff") &&
          stagesLeft === 0 &&
          !needsSignOff && (
            <Button disabled={pending} onClick={() => submit(() => completeJobAction(id))}>
              Complete
            </Button>
          )}
        {canInvoice && status === "completed" && !invoiced && (
          <Button disabled={pending} onClick={() => submit(() => invoiceJobAction(id))}>
            Make the final invoice
          </Button>
        )}
        {canManage && !["completed", "cancelled"].includes(status) && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Why are you cancelling this job?",
                label: "Reason",
                tone: "danger",
                confirmLabel: "Yes, cancel",
                cancelLabel: "Keep it",
              })
              if (reason) submit(() => cancelJobAction(id, reason))
            }}
          >
            Cancel job
          </Button>
        )}
        {canWrite && status === "draft" && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({ title: "Delete this job?", tone: "danger", confirmLabel: "Delete" })
              )
                submit(() => deleteJobAction(id))
            }}
          >
            Delete
          </Button>
        )}
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

export function NextStage({ id, stage }: { id: string; stage: string }) {
  const { pending, submit, formError } = useAction()
  const [note, setNote] = useState("")
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Input
          label="Note (optional)"
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button
          disabled={pending}
          onClick={() =>
            submit(
              () => advanceStageAction(id, note),
              () => setNote(""),
            )
          }
        >
          Mark &ldquo;{stage}&rdquo; done
        </Button>
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

export function SignOffForm({ id, customerName }: { id: string; customerName: string }) {
  const { pending, submit, errors, formError } = useAction()
  return (
    <form
      noValidate
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        submit(() =>
          signOffAction(id, {
            name: String(f.get("name") ?? ""),
            note: String(f.get("note") ?? ""),
          }),
        )
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
        <Input
          label="Signed off by"
          name="name"
          defaultValue={customerName}
          maxLength={120}
          error={errors.name}
        />
        <Input label="Their comments" name="note" maxLength={1000} />
        <Button disabled={pending}>Record sign-off</Button>
      </div>
      <ErrorText>{Object.keys(errors).length ? null : formError}</ErrorText>
    </form>
  )
}

export function LogWork({
  id,
  materials,
  people,
  hasLocation,
  canOther,
}: {
  id: string
  materials: { id: string; name: string; sku: string; unit: string }[]
  people: Option[]
  hasLocation: boolean
  canOther: boolean
}) {
  const [tab, setTab] = useState<"labour" | "material" | "other">("labour")
  const { pending, submit, errors, formError, ok } = useAction()
  return (
    <div className="grid gap-3">
      <div className="flex gap-1 text-sm" role="tablist">
        {(["labour", "material", "other"] as const)
          .filter((t) => (t === "material" ? hasLocation : t === "other" ? canOther : true))
          .map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "rounded-md px-3 py-1.5",
                tab === t ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent",
              )}
            >
              {t === "labour" ? "Time" : t === "material" ? "Material from stock" : "Other cost"}
            </button>
          ))}
      </div>
      <form
        key={tab}
        noValidate
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          const s = (k: string) => String(f.get(k) ?? "")
          const reset = () => form.reset()
          if (tab === "labour")
            submit(
              () =>
                logLabourAction(id, {
                  description: s("description"),
                  minutes: s("minutes"),
                  incurredOn: s("incurredOn"),
                  workerId: s("workerId"),
                  rate: s("rate"),
                }),
              reset,
            )
          else if (tab === "material")
            submit(
              () =>
                useMaterialAction(id, {
                  productId: s("productId"),
                  quantity: s("quantity"),
                  incurredOn: s("incurredOn"),
                }),
              reset,
            )
          else
            submit(
              () =>
                addOtherCostAction(id, {
                  description: s("description"),
                  amount: s("amount"),
                  incurredOn: s("incurredOn"),
                }),
              reset,
            )
        }}
      >
        {tab === "labour" && (
          <div className="grid gap-2 sm:grid-cols-[1fr_6rem_10rem_7rem]">
            <Input
              label="What was done"
              name="description"
              maxLength={300}
              error={errors.description}
            />
            <Input label="Minutes" name="minutes" inputMode="numeric" error={errors.minutes} />
            <Choice label="Who" name="workerId" defaultValue="">
              <option value="">Me</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Choice>
            <Input
              label="Rate / hour"
              name="rate"
              inputMode="decimal"
              placeholder="Job's rate"
              error={errors.rate}
            />
          </div>
        )}
        {tab === "material" && (
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <Choice label="Material" name="productId" defaultValue="" error={errors.productId}>
              <option value="">Choose…</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.sku})
                </option>
              ))}
            </Choice>
            <Input label="Quantity" name="quantity" inputMode="decimal" error={errors.quantity} />
          </div>
        )}
        {tab === "other" && (
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <Input
              label="What"
              name="description"
              maxLength={300}
              placeholder="e.g. Powder coating, delivery"
              error={errors.description}
            />
            <Input label="Amount" name="amount" inputMode="decimal" error={errors.amount} />
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Input
            label="On"
            name="incurredOn"
            type="date"
            defaultValue={todayLocal()}
            className="w-40"
          />
          <Button disabled={pending}>Add to the job</Button>
          {ok && <span className="text-sm text-success">Added</span>}
        </div>
        <ErrorText>
          {Object.keys(errors).length ? (errors.locationId ?? null) : formError}
        </ErrorText>
      </form>
    </div>
  )
}

export function RemoveCost({ id }: { id: string }) {
  const { pending, submit, formError } = useAction()
  return (
    <>
      <Button
        variant="quiet"
        size="sm"
        disabled={pending}
        onClick={async () => {
          if (
            await confirm({
              title: "Remove this entry?",
              description: "Materials go back into stock.",
              tone: "danger",
              confirmLabel: "Remove",
            })
          )
            submit(() => removeCostAction(id))
        }}
      >
        Remove
      </Button>
      {formError && <span className="text-xs text-danger">{formError}</span>}
    </>
  )
}

export function JobFromQuote({ quoteId }: { quoteId: string }) {
  const { pending, submit, formError } = useAction()
  return (
    <span className="inline-grid gap-1">
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() => submit(() => jobFromQuoteAction(quoteId))}
      >
        Make it a job
      </Button>
      {formError && <span className="text-xs text-danger">{formError}</span>}
    </span>
  )
}
