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
import { confirm } from "@templates/ui/confirm"
import { ErrorText } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  type ApprovalResult,
  createRuleAction,
  decideAction,
  deleteRuleAction,
  updateRuleAction,
} from "@/app/actions/approvals"
import { Choice, Input } from "./fields"

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [result, setResult] = useState<ApprovalResult | null>(null)
  const submit = (fn: () => Promise<ApprovalResult>, onOk?: () => void) =>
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
  return { pending, submit, errors, formError }
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-warning/15 text-warning-foreground",
  approved: "bg-success/15 text-success",
  rejected: "bg-danger/10 text-danger",
  cancelled: "bg-muted text-muted-foreground",
}

export function ApprovalStatus({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[status] ?? ""}`}
    >
      {status === "pending" ? "Waiting" : status}
    </span>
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
    step: number
    steps: number
    createdAt: string
  }
}) {
  const { pending, submit, errors, formError } = useAction()
  const [note, setNote] = useState("")
  return (
    <Card className="grid gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={r.link} className="font-medium hover:underline">
            {r.title}
          </Link>
          <p className="text-sm text-muted-foreground">
            {DOC_TYPE_LABELS[r.docType]}
            {r.category && ` · ${r.category}`} · {r.requesterName ?? "Someone"} ·{" "}
            {when(r.createdAt)}
            {r.steps > 1 && ` · step ${r.step + 1} of ${r.steps}`}
          </p>
        </div>
        <p className="text-lg font-semibold tabular-nums">
          {formatMoney(r.amountCents, r.currency)}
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
        <Button disabled={pending} onClick={() => submit(() => decideAction(r.id, true, note))}>
          Approve
        </Button>
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() => submit(() => decideAction(r.id, false, note))}
        >
          Reject
        </Button>
      </div>
      <ErrorText>{errors.note ? null : formError}</ErrorText>
    </Card>
  )
}

export function RequestTable({
  rows,
  empty,
  showRequester,
}: {
  rows: {
    id: string
    title: string
    link: string
    docType: ApprovalDocType
    amountCents: number
    currency: string
    status: string
    requesterName: string | null
    createdAt: Date
    currentStep: number
    steps: unknown[]
  }[]
  empty: string
  showRequester?: boolean
}) {
  if (!rows.length) return <Card className="text-sm text-muted-foreground">{empty}</Card>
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
            <tr key={r.id}>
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
                {formatMoney(r.amountCents, r.currency)}
              </td>
              <td className="px-4 py-2.5">
                <ApprovalStatus status={r.status} />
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
    <ol className="grid gap-2 text-sm">
      {approval.stepLabels.map((label, i) => {
        const d = approval.decisions.find((x) => x.step === i)
        const current = approval.status === "pending" && i === approval.currentStep
        return (
          <li key={`${i}-${label}`} className="flex gap-3">
            <span
              className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                d
                  ? d.approved
                    ? "bg-success/15 text-success"
                    : "bg-danger/10 text-danger"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {i + 1}
            </span>
            <div className="grid gap-0.5">
              <span className="font-medium">{label}</span>
              {d ? (
                <span className="text-muted-foreground">
                  {d.approved ? "Approved" : "Rejected"} by {d.deciderName ?? "someone"} ·{" "}
                  {when(d.decidedAt)}
                  {d.note && <> · &ldquo;{d.note}&rdquo;</>}
                </span>
              ) : current ? (
                <span className="text-muted-foreground">
                  Waiting on {approval.approvers.map((a) => a.name).join(", ") || "an owner"}
                </span>
              ) : (
                <span className="text-muted-foreground">
                  {approval.status === "pending" ? "Later" : "Not needed"}
                </span>
              )}
            </div>
          </li>
        )
      })}
    </ol>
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
  const { pending, submit, errors, formError } = useAction()
  const [steps, setSteps] = useState<Step[]>(
    rule?.steps.map((s) => ({
      approverType: s.approverType,
      approverRole: s.approverRole === "admin" ? ("admin" as const) : ("owner" as const),
      approverUserId: s.approverUserId ?? "",
    })) ?? [blankStep()],
  )
  const setStep = (i: number, patch: Partial<Step>) =>
    setSteps((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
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
        submit(
          () => (rule ? updateRuleAction(rule.id, input) : createRuleAction(input)),
          () => {
            if (!rule) {
              form.reset()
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
          error={errors.name}
          placeholder="e.g. Big purchases"
        />
        <Choice
          label="For"
          name="docType"
          defaultValue={rule?.docType ?? "expense"}
          error={errors.docType}
        >
          {APPROVAL_DOC_TYPES.map((t) => (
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
            error={errors.minAmount}
            placeholder="Any amount"
          />
          <Choice label="Currency" name="currency" defaultValue={rule?.currency ?? "USD"}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice
            label="Department"
            name="departmentId"
            defaultValue={rule?.departmentId ?? ""}
            error={errors.departmentId}
          >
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
            error={errors.category}
            placeholder="Any category, or e.g. equipment"
          />
        </div>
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
              {APPROVER_TYPES.map((t) => (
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
                {APPROVAL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r === "admin" ? "An admin or owner" : "An owner"}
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
      <ErrorText>{Object.keys(errors).length ? null : formError}</ErrorText>
      <div className="flex gap-2">
        <Button disabled={pending}>{rule ? "Save rule" : "Add rule"}</Button>
        {onDone && rule && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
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
      ? s.approverRole === "admin"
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
  const del = useAction()
  if (!rules.length)
    return (
      <p className="text-sm text-muted-foreground">
        No rules yet, so everything goes straight through.
      </p>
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
                                await confirm(
                                  `Delete the rule "${r.name}"? Requests already waiting keep their steps.`,
                                )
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
