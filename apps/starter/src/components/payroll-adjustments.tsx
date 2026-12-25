"use client"

import { parseMoney } from "@templates/core"
import type { PayrollCommand } from "@templates/hr"
import {
  formatMoney,
  type PayItem,
  payKinds,
  payLabels,
  signedPayItem,
} from "@templates/hr/definitions"
import { Button } from "@templates/ui/button"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  FormActions,
  Input,
  SubmitButton,
} from "@templates/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { Plus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"
import { payrollAction } from "@/app/actions/payroll"
import { formatRange } from "./hr-format"
import { useModuleAction } from "./use-module-action"

type Line = NonNullable<PayrollCommand["items"]>[number] & { key: number }
type Props = {
  target: Pick<PayrollCommand, "orgId" | "week" | "frequency" | "overtime" | "revision">
  employeeId: string
  name: string
  currency: string
  end: string
  base: number | null
  items: PayItem[]
  changedCurrency: boolean
}

export function PayrollAdjustments({
  target,
  name,
  employeeId,
  currency,
  end,
  base,
  items,
  changedCurrency,
}: Props) {
  const { pending, submit, formError, reset } =
    useModuleAction<Awaited<ReturnType<typeof payrollAction>>>()
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState<Line[]>([])
  const nextKey = useRef(items.length)
  function add() {
    return { key: nextKey.current++, kind: "allowance" as const, label: "", amount: "" }
  }
  function edit(key: number, patch: Partial<Line>) {
    setLines(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }
  const net = lines.reduce(
    (n, line) => n + signedPayItem({ ...line, cents: parseMoney(line.amount) ?? 0 }),
    base ?? 0,
  )
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (pending) return
        if (value) {
          reset()
          setLines(
            changedCurrency
              ? []
              : items.length
                ? items.map(({ kind, label, cents }, key) => ({
                    key,
                    kind,
                    label,
                    amount: (cents / 100).toFixed(2),
                  }))
                : [add()],
          )
        }
        setOpen(value)
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          {items.length ? "Edit adjustments" : "Add adjustment"}
        </Button>
      </DialogTrigger>
      <ModalContent
        title={"Pay adjustments · " + name}
        description={formatRange(target.week, end) + " · " + currency}
        busy={pending}
        dismissOnOutsideClick={false}
        className="max-w-2xl"
      >
        <ActionForm
          pending={pending}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            submit(
              () =>
                payrollAction({
                  ...target,
                  action: "adjust",
                  currency,
                  employeeId,
                  items: lines.map(({ kind, label, amount }) => ({ kind, label, amount })),
                }),
              () => setOpen(false),
            )
          }}
        >
          <p className="text-sm text-muted-foreground">
            Enter positive amounts for this period only. Taxes and contributions are manual
            deductions.
          </p>
          {changedCurrency && (
            <p className="text-sm text-danger">
              The pay currency changed. Re-enter amounts in {currency} or save an empty list to
              clear the old adjustments.
            </p>
          )}
          {lines.map(({ key, kind, label, amount }, i) => (
            <fieldset
              key={key}
              disabled={pending}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t pt-3 sm:grid-cols-[1.3fr_1.5fr_1fr_auto]"
            >
              <legend className="sr-only">Adjustment {i + 1}</legend>
              <Choice
                className="max-sm:col-span-2"
                label="Type"
                value={kind}
                onChange={(e) => edit(key, { kind: e.target.value as Line["kind"] })}
              >
                {payKinds.map((k) => (
                  <option key={k} value={k}>
                    {payLabels[k]}
                  </option>
                ))}
              </Choice>
              <Input
                placeholder="e.g. Travel allowance"
                className="max-sm:col-span-2"
                label="Description"
                value={label}
                required
                maxLength={80}
                pattern=".*\S.*"
                onChange={(e) => edit(key, { label: e.target.value })}
              />
              <Input
                label={"Amount (" + currency + ")"}
                inputMode="decimal"
                required
                value={amount}
                pattern="[0-9]{1,11}([.][0-9]{1,2})?"
                title="Enter a positive amount with up to two decimal places"
                onChange={(e) => edit(key, { amount: e.target.value })}
              />
              <Button
                size="icon"
                variant="danger"
                type="button"
                aria-label={"Remove adjustment " + (i + 1)}
                onClick={() => setLines(lines.filter((l) => l.key !== key))}
              >
                <Trash2 />
              </Button>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={pending || lines.length >= 32}
              onClick={() => setLines([...lines, add()])}
            >
              <Plus />
              Add line
            </Button>
            {base !== null && Number.isSafeInteger(net) && (
              <span className="text-sm font-medium tabular-nums">
                Net pay {formatMoney(net, currency)}
              </span>
            )}
          </div>
          <ErrorText>{formError}</ErrorText>
          <FormActions className="justify-end border-t pt-4">
            <CancelButton onClick={() => setOpen(false)} />
            <SubmitButton disabled={!lines.length && !items.length}>
              {lines.length ? "Save adjustments" : "Clear adjustments"}
            </SubmitButton>
          </FormActions>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
