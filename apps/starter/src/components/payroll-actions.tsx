"use client"

import type { PayrollCommand } from "@templates/hr"
import { Button } from "@templates/ui/button"
import { confirm, prompt } from "@templates/ui/confirm"
import { ErrorText } from "@templates/ui/form"
import { payrollAction } from "@/app/actions/payroll"
import { useModuleAction } from "./use-module-action"

type Action = Exclude<PayrollCommand["action"], "adjust">
type Props = {
  target: Omit<PayrollCommand, "action" | "detail">
  summary: string
  actions: Action[]
  mine: boolean
}

export function PayrollActions({ target, summary, actions, mine }: Props) {
  const { pending, submit, formError } =
    useModuleAction<Awaited<ReturnType<typeof payrollAction>>>()
  const labels = {
    submit: "Submit for review",
    approve: "Approve payroll",
    return: mine ? "Withdraw" : "Return for changes",
    pay: "Record payment",
  }
  async function act(action: Action) {
    const confirmLabel = labels[action]
    let detail: string | undefined
    if (action === "pay" || action === "return") {
      const paying = action === "pay"
      const answer = await prompt({
        title: paying
          ? "Record payroll as paid?"
          : mine
            ? "Withdraw this payroll?"
            : "Return payroll for changes?",
        description: paying
          ? `${summary}. Confirm only after the full amount has been paid. This records spending in Finance and cannot be undone. It does not transfer funds.`
          : `${summary}. The submitted figures will stay in history. The period will reopen for corrections.`,
        label: paying ? "Payment reference" : "Reason",
        placeholder: paying ? "Transaction ID or check number" : "Explain what needs to change",
        required: true,
        maxLength: paying ? 120 : 500,
        multiline: !paying,
        confirmLabel,
        tone: paying ? "danger" : "default",
      })
      if (answer === null) return
      detail = answer
    } else if (
      !(await confirm({
        title:
          action === "submit" ? "Submit this period for review?" : "Approve and lock this payroll?",
        description:
          action === "submit"
            ? `${summary}. Another HR manager must approve these figures. No payment will be recorded.`
            : `${summary}. Approval permanently locks the amounts. Recording payment is a separate step.`,
        confirmLabel,
      }))
    )
      return
    submit(() => payrollAction({ ...target, action, detail }))
  }
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            type="button"
            key={action}
            disabled={pending}
            variant={action === "return" ? "ghost" : "primary"}
            onClick={() => act(action)}
          >
            {labels[action]}
          </Button>
        ))}
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}
