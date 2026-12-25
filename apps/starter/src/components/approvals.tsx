"use client"

import {
  APPROVAL_DOC_TYPES,
  APPROVAL_ROLES,
  APPROVER_LABELS,
  APPROVER_TYPES,
  type ApprovalDocType,
  type ApproverType,
  CURRENCIES,
  DOC_TYPE_LABELS,
  formatMoney,
  MAX_STEPS,
} from "@templates/approvals/definitions"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { ConfirmButton, confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  FormFooter,
  Input,
  SubmitButton,
} from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import { toast } from "@templates/ui/toast"
import { WorkflowStepper } from "@templates/ui/workflow-stepper"
import { Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import {
  type ApprovalResult,
  completeReviewAction,
  createRuleAction,
  decideAction,
  deleteRuleAction,
  updateRuleAction,
  withdrawReviewAction,
} from "@/app/actions/approvals"
import { BusinessStatus } from "@/components/business-status"
import { useModuleAction } from "./use-module-action"

export function ApprovalStatus({ status }: { status: string }) {
  return (
    <BusinessStatus status={status}>{status === "pending" ? "Waiting" : undefined}</BusinessStatus>
  )
}

const when = (iso: string | Date) =>
  new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(iso))

// ---------- Inbox ----------

export function ApprovalItem({
  request: r,
}: {
  request: {
    id: string
    title: string
    link: string
    docType: ApprovalDocType
    amountCents: number
    currency: string
    category: string | null
    requesterName: string | null
    details?: string
    step: number
    steps: number
    createdAt: string
  }
}) {
  const { pending, submit, errors, formError } = useModuleAction<ApprovalResult>()
  const [note, setNote] = useState("")
  return (
    <Card
      id={"review-" + r.id}
      className="grid scroll-mt-20 gap-3 p-4 target:ring-2 target:ring-blue-500"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={r.link} className="font-medium hover:underline">
            {r.title}
          </Link>
          <p className="text-sm text-muted-foreground">
            {r.details && <span className="block text-foreground">{r.details}</span>}
            {DOC_TYPE_LABELS[r.docType]}
            {r.category &&
              r.docType !== "production_release" &&
              r.docType !== "production_time" &&
              ` · ${r.category}`}{" "}
            · {r.requesterName ?? "Someone"} · {when(r.createdAt)}
            {r.steps > 1 && ` · step ${r.step + 1} of ${r.steps}`}
          </p>
        </div>
        <p className="text-lg font-semibold tabular-nums">
          {r.docType === "production_time"
            ? "Card time"
            : r.docType === "production_release"
              ? "Draft v" + r.category
              : formatMoney(r.amountCents, r.currency)}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Input
          label="Note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Needed to reject"
          maxLength={1000}
          className="min-w-0 flex-1"
          error={errors.note}
        />
        <ConfirmButton
          confirmation={{
            title: "Approve this request?",
            description: `${r.title} · ${r.docType === "production_time" ? "Card time" : r.docType === "production_release" ? "Draft v" + r.category : formatMoney(r.amountCents, r.currency)}`,
            confirmLabel: "Approve",
            tone: "danger",
          }}
          disabled={pending}
          onConfirm={() => submit(() => decideAction(r.id, true, note))}
        >
          Approve
        </ConfirmButton>
        <ConfirmButton
          confirmation={{
            title: "Reject this request?",
            description: `${r.title} · ${r.docType === "production_time" ? "Card time" : r.docType === "production_release" ? "Draft v" + r.category : formatMoney(r.amountCents, r.currency)}`,
            confirmLabel: "Reject",
            tone: "danger",
          }}
          variant="ghost"
          disabled={pending}
          onConfirm={() => submit(() => decideAction(r.id, false, note))}
        >
          Reject
        </ConfirmButton>
      </div>
      <ErrorText>{errors.note ? null : formError}</ErrorText>
    </Card>
  )
}

function ReviewActions({
  id,
  approved,
  refund,
  canCancel,
}: {
  id: string
  approved: boolean
  refund: boolean
  canCancel: boolean
}) {
  const { pending, submit, formError, errors } = useModuleAction<ApprovalResult>()
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {approved && (
        <ConfirmButton
          confirmation={{
            title: refund ? "Complete the approved refund?" : "Apply the approved count?",
            description: refund
              ? "This records the refund against the sale."
              : "This updates the quantity on hand.",
            confirmLabel: refund ? "Complete refund" : "Apply count",
            tone: "danger",
          }}
          size="sm"
          disabled={pending}
          onConfirm={() =>
            submit(
              () => completeReviewAction(id),
              () => toast.success(refund ? "Refund recorded" : "Stock updated"),
            )
          }
        >
          {refund ? "Complete refund" : "Apply count"}
        </ConfirmButton>
      )}
      {canCancel && (
        <ConfirmButton
          confirmation={{
            title: "Withdraw this request?",
            description: "It will no longer be available for review.",
            confirmLabel: "Withdraw",
            tone: "danger",
          }}
          size="sm"
          variant="ghost"
          disabled={pending}
          onConfirm={() => submit(() => withdrawReviewAction(id))}
        >
          Cancel request
        </ConfirmButton>
      )}
      {(formError || Object.keys(errors).length > 0) && (
        <p role="alert" className="text-danger">
          {formError ?? Object.values(errors)[0]}
        </p>
      )}
    </div>
  )
}

export function RequestTable({
  rows,
  empty,
  showRequester,
  execution,
}: {
  rows: {
    id: string
    title: string
    link: string
    docType: ApprovalDocType
    amountCents: number
    currency: string
    canExecute?: boolean
    executedAt?: Date | null
    rejectionNote?: string | null
    status: string
    requesterName: string | null
    createdAt: Date
    currentStep: number
    steps: unknown[]
  }[]
  empty: string
  execution?: boolean
  showRequester?: boolean
}) {
  if (!rows.length) return <EmptyState compact className="rounded-xl border" title={empty} />
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">What</th>
            {showRequester && <th className="px-4 py-2 font-medium">Asked by</th>}
            <th className="px-4 py-2 text-right font-medium">Amount</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2 font-medium">Asked</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr
              key={r.id}
              id={
                (!showRequester || execution) &&
                r.status === "approved" &&
                !r.executedAt &&
                r.canExecute !== false
                  ? "complete-" + r.id
                  : undefined
              }
              className="scroll-mt-20 target:bg-blue-50 dark:target:bg-blue-950"
            >
              <td className="px-4 py-2.5">
                <Link href={r.link} className="font-medium hover:underline">
                  {r.title}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {DOC_TYPE_LABELS[r.docType]}
                  {r.status === "pending" &&
                    r.steps.length > 1 &&
                    ` · step ${r.currentStep + 1} of ${r.steps.length}`}
                </span>
              </td>
              {showRequester && <td className="px-4 py-2.5">{r.requesterName ?? "Someone"}</td>}
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.docType === "production_time"
                  ? "Card time"
                  : r.docType === "production_release"
                    ? "Release review"
                    : formatMoney(r.amountCents, r.currency)}
              </td>
              <td className="px-4 py-2.5">
                <ApprovalStatus status={r.executedAt ? "completed" : r.status} />
                {!showRequester &&
                  r.status === "approved" &&
                  !r.executedAt &&
                  r.canExecute === false &&
                  (r.docType === "pos_refund" || r.docType === "stock_variance") && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Waiting for an assigned operator.
                    </p>
                  )}
                {r.rejectionNote && (
                  <p className="mt-1 text-xs text-muted-foreground">{r.rejectionNote}</p>
                )}
                {(!showRequester || execution) &&
                  (r.docType === "pos_refund" || r.docType === "stock_variance") &&
                  !r.executedAt &&
                  (r.status === "approved" || r.status === "pending") && (
                    <ReviewActions
                      id={r.id}
                      canCancel={!execution}
                      approved={r.status === "approved" && r.canExecute !== false}
                      refund={r.docType === "pos_refund"}
                    />
                  )}
              </td>
              <td className="px-4 py-2.5 text-muted-foreground">{when(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

/** The trail on a document: each step, who decided, and who can decide now. */
export function ApprovalTrail({
  approval,
}: {
  approval: {
    status: string
    currentStep: number
    stepLabels: string[]
    decisions: {
      step: number
      approved: boolean
      note: string | null
      deciderName: string | null
      decidedAt: Date
    }[]
    approvers: { id: string; name: string }[]
  }
}) {
  return (
    <WorkflowStepper
      vertical
      label="Approval steps"
      steps={approval.stepLabels.map((label, i) => {
        const decision = approval.decisions.find((d) => d.step === i)
        if (decision)
          return {
            label,
            state: decision.approved ? "complete" : "rejected",
            detail: (
              <>
                {decision.approved ? "Approved" : "Rejected"} by {decision.deciderName ?? "someone"}{" "}
                · {when(decision.decidedAt)}
                {decision.note && <> · &ldquo;{decision.note}&rdquo;</>}
              </>
            ),
          }
        if (approval.status !== "pending") return { label, state: "skipped", detail: "Not needed" }
        if (i === approval.currentStep)
          return {
            label,
            state: "waiting",
            detail: approval.approvers.length
              ? "Waiting on " + approval.approvers.map((a) => a.name).join(", ")
              : "No eligible approver available.",
          }
        return { label, state: "upcoming", detail: "Later" }
      })}
    />
  )
}

// ---------- Rules ----------

type Step = {
  approverType: ApproverType
  approverRole: (typeof APPROVAL_ROLES)[number]
  approverUserId: string
}
export type RuleView = {
  id: string
  docType: ApprovalDocType
  name: string
  minAmountCents: number | null
  currency: string | null
  departmentId: string | null
  category: string | null
  active: boolean
  steps: {
    approverType: ApproverType
    approverRole: string | null
    approverUserId: string | null
  }[]
}
type Options = {
  docTypes: ApprovalDocType[]
  people: { id: string; name: string; role: string }[]
  departments: { id: string; name: string }[]
}

const blankStep = (): Step => ({ approverType: "role", approverRole: "owner", approverUserId: "" })

export function RuleForm({
  rule,
  options,
  onDone,
}: {
  rule?: RuleView
  options: Options
  onDone?: () => void
}) {
  const { pending, submit, errors, formError } = useModuleAction<ApprovalResult>()
  const types = APPROVAL_DOC_TYPES.filter(
    (t) => options.docTypes.includes(t) || rule?.docType === t,
  )
  const initialType =
    rule?.docType ?? (types.includes("expense") ? "expense" : (types[0] ?? "expense"))
  const [docType, setDocType] = useState<ApprovalDocType>(initialType)
  const retail = docType === "pos_refund" || docType === "stock_variance"
  const [steps, setSteps] = useState<Step[]>(
    rule?.steps.map((s) => ({
      approverType: s.approverType,
      approverRole:
        s.approverRole === "assigned"
          ? ("assigned" as const)
          : s.approverRole === "admin"
            ? ("admin" as const)
            : ("owner" as const),
      approverUserId: s.approverUserId ?? "",
    })) ?? [blankStep()],
  )
  const setStep = (i: number, patch: Partial<Step>) =>
    setSteps((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const input = {
          docType: String(f.get("docType")) as ApprovalDocType,
          name: String(f.get("name") ?? ""),
          minAmount: String(f.get("minAmount") ?? ""),
          currency: String(f.get("currency") ?? "USD") as (typeof CURRENCIES)[number],
          departmentId: String(f.get("departmentId") ?? ""),
          category: String(f.get("category") ?? ""),
          active: f.get("active") === "on",
          steps,
        }
        if (
          !(await confirmForm(e.currentTarget, {
            title: `Save approval rule “${input.name}”?`,
            description: input.active
              ? "New matching requests will follow these steps."
              : "This rule will be inactive for new requests.",
            confirmLabel: "Save rule",
          }))
        )
          return
        submit(
          () => (rule ? updateRuleAction(rule.id, input) : createRuleAction(input)),
          () => {
            if (!rule) {
              form.reset()
              setDocType(initialType)
              setSteps([blankStep()])
            }
            onDone?.()
          },
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Name"
          name="name"
          defaultValue={rule?.name}
          maxLength={120}
          placeholder="e.g. Big purchases"
        />
        <Choice
          label="For"
          name="docType"
          value={docType}
          onChange={(e) => {
            const next = e.target.value as ApprovalDocType
            setDocType(next)
            if (next === "pos_refund" || next === "stock_variance")
              setSteps((all) =>
                all.map((s) =>
                  s.approverType === "role" || s.approverType === "user" ? s : blankStep(),
                ),
              )
            else
              setSteps((all) => all.map((s) => (s.approverRole === "assigned" ? blankStep() : s)))
          }}
          error={errors.docType}
        >
          {types.map((t) => (
            <option key={t} value={t}>
              {DOC_TYPE_LABELS[t]}
            </option>
          ))}
        </Choice>
      </div>
      <fieldset className="grid gap-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">When (leave blank for any)</legend>
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          <Input
            label="Amount from"
            name="minAmount"
            inputMode="decimal"
            defaultValue={
              rule?.minAmountCents != null ? (rule.minAmountCents / 100).toFixed(2) : ""
            }
            placeholder="Any amount"
          />
          <Choice label="Currency" name="currency" defaultValue={rule?.currency ?? "USD"}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </div>
        {retail ? (
          <p className="text-sm text-muted-foreground">
            {docType === "stock_variance"
              ? "The threshold uses the absolute count difference at unit cost."
              : "The threshold uses the amount being refunded."}{" "}
            Leave it blank to review every request. The requester completes approved changes.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice label="Department" name="departmentId" defaultValue={rule?.departmentId ?? ""}>
              <option value="">Any department</option>
              {options.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Choice>
            <Input
              label="Category"
              name="category"
              defaultValue={rule?.category ?? ""}
              maxLength={60}
              placeholder="Any category"
            />
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Who approves, in order</legend>
        {steps.map((s, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1.5rem_1fr_1fr_auto]">
            <span className="hidden pb-2 text-sm text-muted-foreground sm:block">{i + 1}.</span>
            <Choice
              label={`Step ${i + 1}`}
              value={s.approverType}
              onChange={(e) => setStep(i, { approverType: e.target.value as ApproverType })}
            >
              {APPROVER_TYPES.filter((t) => !retail || t === "role" || t === "user").map((t) => (
                <option key={t} value={t}>
                  {APPROVER_LABELS[t]}
                </option>
              ))}
            </Choice>
            {s.approverType === "role" ? (
              <Choice
                label="Role"
                value={s.approverRole}
                onChange={(e) =>
                  setStep(i, { approverRole: e.target.value as (typeof APPROVAL_ROLES)[number] })
                }
                error={errors[`steps.${i}.approverRole`]}
              >
                {APPROVAL_ROLES.filter((r) => retail || r !== "assigned").map((r) => (
                  <option key={r} value={r}>
                    {r === "assigned"
                      ? "Assigned site reviewer"
                      : r === "admin"
                        ? "An admin or owner"
                        : "An owner"}
                  </option>
                ))}
              </Choice>
            ) : s.approverType === "user" ? (
              <Choice
                label="Person"
                value={s.approverUserId}
                onChange={(e) => setStep(i, { approverUserId: e.target.value })}
                error={errors[`steps.${i}.approverUserId`]}
              >
                <option value="">Choose…</option>
                {options.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Choice>
            ) : (
              <p className="pb-2 text-xs text-muted-foreground">
                {s.approverType === "manager"
                  ? "Set in each person's staff record. No manager: an owner decides."
                  : "Set in HR setup. No head: an owner decides."}
              </p>
            )}
            <Button
              type="button"
              variant="quiet"
              size="icon"
              aria-label={`Remove step ${i + 1}`}
              disabled={steps.length === 1}
              onClick={() => setSteps((all) => all.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <ErrorText>{errors.steps ?? null}</ErrorText>
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={steps.length >= MAX_STEPS}
            onClick={() => setSteps((all) => [...all, blankStep()])}
          >
            <Plus /> Add a step
          </Button>
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="active"
          defaultChecked={rule?.active ?? true}
          className="size-4"
        />
        Active
      </label>
      <ErrorText>{formError}</ErrorText>
      <FormFooter>
        {onDone && rule && <CancelButton variant="ghost" onClick={onDone} />}
        <SubmitButton>{rule ? "Save rule" : "Add rule"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

function describeRule(r: RuleView, options: Options) {
  const when: string[] = []
  if (r.minAmountCents != null && r.currency)
    when.push(`${formatMoney(r.minAmountCents, r.currency)} or more`)
  if (r.departmentId)
    when.push(
      `from ${options.departments.find((d) => d.id === r.departmentId)?.name ?? "a department"}`,
    )
  if (r.category) when.push(`in ${r.category}`)
  const who = r.steps.map((s) =>
    s.approverType === "role"
      ? s.approverRole === "assigned"
        ? "assigned site reviewer"
        : s.approverRole === "admin"
          ? "an admin"
          : "an owner"
      : s.approverType === "user"
        ? (options.people.find((p) => p.id === s.approverUserId)?.name ?? "a person who left")
        : s.approverType === "manager"
          ? "their manager"
          : "the department head",
  )
  return { when: when.length ? when.join(", ") : "Always", who: who.join(", then ") }
}

export function RuleList({ rules, options }: { rules: RuleView[]; options: Options }) {
  const [editing, setEditing] = useState<string | null>(null)
  const del = useModuleAction<ApprovalResult>()
  if (!rules.length)
    return (
      <EmptyState
        compact
        title="No approval rules yet."
        description="Requests go straight through until a rule applies."
      />
    )
  return (
    <div className="grid gap-4">
      <ErrorText>{del.formError}</ErrorText>
      {APPROVAL_DOC_TYPES.filter((t) => rules.some((r) => r.docType === t)).map((t) => (
        <div key={t} className="grid gap-2">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {DOC_TYPE_LABELS[t]}
          </h3>
          <ul className="divide-y rounded-lg border">
            {rules
              .filter((r) => r.docType === t)
              .map((r) => {
                const d = describeRule(r, options)
                return (
                  <li key={r.id} className="grid gap-3 p-3 text-sm">
                    {editing === r.id ? (
                      <RuleForm rule={r} options={options} onDone={() => setEditing(null)} />
                    ) : (
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="grid gap-0.5">
                          <span className="font-medium">
                            {r.name}
                            {!r.active && (
                              <span className="ml-2 text-xs text-muted-foreground">(off)</span>
                            )}
                          </span>
                          <span className="text-muted-foreground">
                            {d.when} → {d.who}
                          </span>
                        </div>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setEditing(r.id)}>
                            Edit
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={del.pending}
                            onClick={async () => {
                              if (
                                await confirm({
                                  title: `Delete the rule “${r.name}”?`,
                                  description: "Requests already waiting keep their steps.",
                                  confirmLabel: "Delete rule",
                                  tone: "danger",
                                })
                              )
                                del.submit(() => deleteRuleAction(r.id))
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
          </ul>
        </div>
      ))}
    </div>
  )
}
