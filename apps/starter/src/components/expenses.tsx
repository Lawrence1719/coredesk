"use client"

import {
  CURRENCIES,
  EXPENSE_PAID_VIA,
  type ExpenseStatus,
  PAID_VIA_LABELS,
  STATUS_LABELS,
} from "@templates/expenses/definitions"
import { Button } from "@templates/ui/button"
import { ErrorText } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { useId, useState, useTransition } from "react"

import {
  cancelExpenseAction,
  type ExpenseResult,
  submitExpenseAction,
} from "@/app/actions/expenses"

import { Choice, Input } from "./fields"

const STYLE: Record<ExpenseStatus, string> = {
  submitted: "bg-warning/15 text-warning-foreground",
  approved: "bg-success/15 text-success",
  rejected: "bg-danger/10 text-danger",
  cancelled: "bg-muted text-muted-foreground",
}

export function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STYLE[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}

const todayLocal = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())

export function ExpenseForm({
  currency,
  categories,
  departments,
}: {
  currency: string
  categories: string[]
  departments: { id: string; name: string }[]
}) {
  const router = useRouter()
  const listId = useId()
  const [pending, start] = useTransition()
  const [result, setResult] = useState<ExpenseResult | null>(null)
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {}
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const s = (k: string) => String(f.get(k) ?? "")
        start(async () => {
          const r = await submitExpenseAction({
            spentOn: s("spentOn"),
            amount: s("amount"),
            currency: s("currency") as (typeof CURRENCIES)[number],
            category: s("category"),
            description: s("description"),
            paidVia: s("paidVia") as (typeof EXPENSE_PAID_VIA)[number],
            departmentId: s("departmentId"),
          })
          setResult(r)
          if (r.ok) {
            form.reset()
            router.refresh()
          }
        })
      }}
    >
      <Input
        label="What for"
        name="description"
        maxLength={500}
        error={errors.description}
        placeholder="e.g. Taxi to the supplier"
      />
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <Input label="Amount" name="amount" inputMode="decimal" error={errors.amount} />
        <Choice label="Currency" name="currency" defaultValue={currency}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input
          label="Date"
          name="spentOn"
          type="date"
          defaultValue={todayLocal()}
          error={errors.spentOn}
        />
        <Choice label="Paid by" name="paidVia" defaultValue="card">
          {EXPENSE_PAID_VIA.map((p) => (
            <option key={p} value={p}>
              {PAID_VIA_LABELS[p]}
            </option>
          ))}
        </Choice>
      </div>
      <Input
        label="Category"
        name="category"
        list={listId}
        maxLength={60}
        error={errors.category}
      />
      <datalist id={listId}>
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {departments.length > 0 && (
        <Choice label="Department" name="departmentId" defaultValue="" error={errors.departmentId}>
          <option value="">None</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Choice>
      )}
      <ErrorText>{result && !result.ok && !result.fieldErrors ? result.error : null}</ErrorText>
      {result?.ok && (
        <p className="text-sm text-success">
          {result.status === "approved" ? "Recorded as money out." : "Sent for approval."}
        </p>
      )}
      <Button disabled={pending}>{pending ? "Saving…" : "Record expense"}</Button>
    </form>
  )
}

export function WithdrawExpense({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await cancelExpenseAction(id)
            if (r.ok) router.refresh()
            else setError(r.error)
          })
        }
      >
        Withdraw
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
