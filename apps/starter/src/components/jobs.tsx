"use client"

import { CURRENCIES, type JobStatus, STATUS_LABELS } from "@templates/jobs/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ConfirmButton, confirm, confirmForm, prompt } from "@templates/ui/confirm"
import { ActionForm, Choice, ErrorText, FormFooter, Input, SubmitButton } from "@templates/ui/form"
import { useState } from "react"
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
import { BusinessStatus } from "@/components/business-status"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type Option = { id: string; name: string }
type Currency = (typeof CURRENCIES)[number]

const todayLocal = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <BusinessStatus status={status}>{STATUS_LABELS[status]}</BusinessStatus>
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
  const { pending, submit, errors, formError, ok } = useModuleAction<JobResult>()
  const [pricing, setPricing] = useState(initial.pricing)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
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
          placeholder="e.g. Custom shelving"
          name="title"
          defaultValue={initial.title}
          maxLength={200}
          className="sm:col-span-2"
        />
        <Choice
          label="Customer"
          name="customerId"
          defaultValue={initial.customerId}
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
        <Input label="Due" name="dueOn" type="date" defaultValue={initial.dueOn} />
        <Choice label="Materials from" name="locationId" defaultValue={initial.locationId}>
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
              />
              <Input
                label="Deposit (%)"
                placeholder="20"
                name="depositPercent"
                inputMode="numeric"
                defaultValue={initial.depositPercent}
              />
            </>
          ) : (
            <Input
              label="Markup (%)"
              placeholder="10"
              name="markupPercent"
              inputMode="numeric"
              defaultValue={initial.markupPercent}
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
          />
          <Input
            label="Labour (hours)"
            placeholder="0"
            name="estLabourHours"
            inputMode="decimal"
            defaultValue={initial.estLabourHours}
          />
          <Input
            label="Labour per hour"
            name="labourRate"
            inputMode="decimal"
            defaultValue={initial.labourRate}
          />
          <Input
            label="Other"
            name="estOther"
            inputMode="decimal"
            defaultValue={initial.estOther}
          />
        </div>
      </fieldset>
      <ErrorText>
        {Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      </ErrorText>
      <FormFooter saved={ok && !!id}>
        {!id && <EditorCancel href="/jobs" />}
        <SubmitButton>{id ? "Save" : "Create job"}</SubmitButton>
      </FormFooter>
    </ActionForm>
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
  const { pending, submit, formError } = useModuleAction<JobResult>()
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {canWrite && status === "draft" && (
          <ConfirmButton
            confirmation={{ title: "Start this job?", confirmLabel: "Start job" }}
            disabled={pending}
            onConfirm={() => submit(() => startJobAction(id))}
          >
            Start the job
          </ConfirmButton>
        )}
        {canWrite &&
          (status === "in_progress" || status === "awaiting_signoff") &&
          stagesLeft === 0 &&
          !needsSignOff && (
            <ConfirmButton
              confirmation={{ title: "Mark this job complete?", confirmLabel: "Complete job" }}
              disabled={pending}
              onConfirm={() => submit(() => completeJobAction(id))}
            >
              Complete
            </ConfirmButton>
          )}
        {canInvoice && status === "completed" && !invoiced && (
          <ConfirmButton
            confirmation={{
              title: "Create an invoice for this job?",
              confirmLabel: "Create invoice",
            }}
            disabled={pending}
            onConfirm={() => submit(() => invoiceJobAction(id))}
          >
            Make the final invoice
          </ConfirmButton>
        )}
        {canManage && !["completed", "cancelled"].includes(status) && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Why are you cancelling this job?",
                label: "Reason",
                placeholder: "Reason for cancelling the job",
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
  const { pending, submit, formError } = useModuleAction<JobResult>()
  const [note, setNote] = useState("")
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Input
          label="Note (optional)"
          placeholder="Add a progress update"
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1"
        />
        <ConfirmButton
          confirmation={{
            title: `Mark “${stage}” done?`,
            description: note,
            confirmLabel: "Complete stage",
          }}
          disabled={pending}
          onConfirm={() =>
            submit(
              () => advanceStageAction(id, note),
              () => setNote(""),
            )
          }
        >
          Mark &ldquo;{stage}&rdquo; done
        </ConfirmButton>
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

export function SignOffForm({ id, customerName }: { id: string; customerName: string }) {
  const { pending, submit, errors, formError } = useModuleAction<JobResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Record customer sign-off?",
            description: `Signed off by ${f.get("name")}.`,
            confirmLabel: "Record sign-off",
          }))
        )
          return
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
          placeholder="Customer’s full name"
          name="name"
          defaultValue={customerName}
          maxLength={120}
        />
        <Input
          label="Their comments"
          placeholder="Feedback or sign-off notes"
          name="note"
          maxLength={1000}
        />
        <SubmitButton>Record sign-off</SubmitButton>
      </div>
      <ErrorText>{formError}</ErrorText>
    </ActionForm>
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
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [tab, setTab] = useState<"labour" | "material" | "other">("labour")
  const { pending, submit, errors, formError, ok } = useModuleAction<JobResult>()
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
      <ActionForm
        pending={pending}
        errors={errors}
        key={tab}
        noValidate
        className="grid gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          const s = (k: string) => String(f.get(k) ?? "")
          const reset = () => form.reset()
          if (
            !(await confirmForm(e.currentTarget, {
              title:
                tab === "material"
                  ? "Use materials on this job?"
                  : tab === "labour"
                    ? "Record labour?"
                    : "Add this job cost?",
              description:
                tab === "material"
                  ? `This will take ${s("quantity")} out of stock.`
                  : tab === "labour"
                    ? `${s("minutes")} minutes · ${s("description")}`
                    : `${s("amount")} · ${s("description")}`,
              confirmLabel: tab === "material" ? "Use materials" : "Record cost",
            }))
          )
            return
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
                  requestId,
                  productId: s("productId"),
                  quantity: s("quantity"),
                  incurredOn: s("incurredOn"),
                }),
              () => {
                reset()
                setRequestId(crypto.randomUUID())
              },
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
              placeholder="Describe the work"
              name="description"
              maxLength={300}
            />
            <Input label="Minutes" placeholder="30" name="minutes" inputMode="numeric" />
            <Choice label="Who" name="workerId" defaultValue="">
              <option value="">Me</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Choice>
            <Input label="Rate / hour" name="rate" inputMode="decimal" placeholder="Job's rate" />
          </div>
        )}
        {tab === "material" && (
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <Choice label="Material" name="productId" defaultValue="">
              <option value="">Choose…</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.sku})
                </option>
              ))}
            </Choice>
            <Input label="Quantity" placeholder="1" name="quantity" inputMode="decimal" />
          </div>
        )}
        {tab === "other" && (
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <Input
              label="What"
              name="description"
              maxLength={300}
              placeholder="e.g. Powder coating, delivery"
            />
            <Input label="Amount" name="amount" inputMode="decimal" />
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
          <SubmitButton>Add to the job</SubmitButton>
          {ok && <span className="text-sm text-success">Added</span>}
        </div>
        <ErrorText>
          {Object.keys(errors).length ? (errors.locationId ?? null) : formError}
        </ErrorText>
      </ActionForm>
    </div>
  )
}

export function RemoveCost({ id }: { id: string }) {
  const { pending, submit, formError } = useModuleAction<JobResult>()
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
  const { pending, submit, formError } = useModuleAction<JobResult>()
  return (
    <span className="inline-grid gap-1">
      <ConfirmButton
        confirmation={{ title: "Create a job from this quote?", confirmLabel: "Create job" }}
        variant="ghost"
        disabled={pending}
        onConfirm={() => submit(() => jobFromQuoteAction(quoteId))}
      >
        Make it a job
      </ConfirmButton>
      {formError && <span className="text-xs text-danger">{formError}</span>}
    </span>
  )
}
