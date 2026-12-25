"use client"

import {
  CURRENCIES,
  EXPENSE_PAID_VIA,
  type ExpenseStatus,
  PAID_VIA_LABELS,
  STATUS_LABELS,
} from "@templates/expenses/definitions"
import { ConfirmButton, confirmForm } from "@templates/ui/confirm"
import { ActionForm, Choice, ErrorText, FormFooter, Input, SubmitButton } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  cancelExpenseAction,
  type ExpenseResult,
  submitExpenseAction,
} from "@/app/actions/expenses"
import { BusinessStatus } from "@/components/business-status"
import { useCreationHost } from "./quick-create-context"
import { useModuleAction } from "./use-module-action"

export function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return <BusinessStatus status={status}>{STATUS_LABELS[status]}</BusinessStatus>
}

const todayLocal = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())

export function ExpenseForm({
  spentOn,
  currency,
  categories,
  departments,
}: {
  spentOn?: string
  currency: string
  categories: string[]
  departments: { id: string; name: string }[]
}) {
  const { pending, submit, result, errors, formError } = useModuleAction<ExpenseResult>()
  const quick = useCreationHost(pending)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const s = (k: string) => String(f.get(k) ?? "")
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Record this expense?",
            description: `${s("currency")} ${s("amount")} · ${s("description")}`,
            confirmLabel: "Record expense",
          }))
        )
          return
        submit(
          () =>
            submitExpenseAction(
              {
                spentOn: s("spentOn"),
                amount: s("amount"),
                currency: s("currency") as (typeof CURRENCIES)[number],
                category: s("category"),
                description: s("description"),
                paidVia: s("paidVia") as (typeof EXPENSE_PAID_VIA)[number],
                departmentId: s("departmentId"),
              },
              quick?.orgId,
            ).catch(() => ({
              ok: false as const,
              error: "Unable to confirm the expense. Check Expenses before retrying.",
            })),
          (r) => {
            if (quick && r.id) quick.created(r.id, r.status)
            form.reset()
          },
        )
      }}
    >
      <Input
        label="What for"
        autoFocus={!!quick}
        name="description"
        maxLength={500}
        placeholder="e.g. Taxi to the supplier"
      />
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <Input label="Amount" name="amount" inputMode="decimal" />
        <Choice label="Currency" name="currency" defaultValue={currency}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
      </div>
      <div className="grid gap-3 @[19rem]:grid-cols-2">
        <Input label="Date" name="spentOn" type="date" defaultValue={spentOn ?? todayLocal()} />
        <Choice label="Paid by" name="paidVia" defaultValue="card">
          {EXPENSE_PAID_VIA.map((p) => (
            <option key={p} value={p}>
              {PAID_VIA_LABELS[p]}
            </option>
          ))}
        </Choice>
      </div>
      <Choice placeholder="Choose or type" editable label="Category" name="category" maxLength={60}>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </Choice>
      {departments.length > 0 && (
        <Choice label="Department" name="departmentId" defaultValue="">
          <option value="">None</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Choice>
      )}
      <ErrorText>{formError}</ErrorText>
      {result?.ok && (
        <p className="text-sm text-success">
          {result.status === "approved" ? "Recorded as money out." : "Sent for approval."}
        </p>
      )}
      <FormFooter>
        <SubmitButton>Record expense</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function WithdrawExpense({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="grid justify-items-end gap-1">
      <ConfirmButton
        confirmation={{
          title: "Withdraw this expense?",
          description: "This takes the expense out of review.",
          confirmLabel: "Withdraw",
          tone: "danger",
        }}
        variant="ghost"
        disabled={pending}
        onConfirm={() =>
          start(async () => {
            const r = await cancelExpenseAction(id)
            if (r.ok) router.refresh()
            else setError(r.error)
          })
        }
      >
        Withdraw
      </ConfirmButton>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
