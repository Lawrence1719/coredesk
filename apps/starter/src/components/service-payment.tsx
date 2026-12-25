"use client"

import { centsToInput, formatMoney } from "@templates/core"
import { Button } from "@templates/ui/button"
import { confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  FormActions,
  Input,
  SubmitButton,
} from "@templates/ui/form"
import { Dialog, DialogClose, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { Receipt } from "lucide-react"
import { useState } from "react"
import { collectServicePayment } from "@/app/actions/service-collections"
import type { ServiceBalance } from "@/lib/service-collections"
import { useModuleAction } from "./use-module-action"

export function RecordPayment({ bill }: { bill: ServiceBalance }) {
  const [open, setOpen] = useState(false)
  const { pending, formError, submit, reset } =
    useModuleAction<Awaited<ReturnType<typeof collectServicePayment>>>()
  const { orgId, source, refId, currency, paidCents, dueCents, customer } = bill
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) {
          reset()
          setOpen(value)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm">
          Record payment
        </Button>
      </DialogTrigger>
      <ModalContent
        title="Record payment"
        icon={<Receipt aria-hidden />}
        busy={pending}
        className="max-w-md"
      >
        <ActionForm
          pending={pending}
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const method = String(data.get("method")) as "cash" | "card" | "other"
            const amount = String(data.get("amount")).trim()
            if (
              !(await confirmForm(e.currentTarget, {
                title: "Confirm payment received?",
                description: `${customer} · ${currency} ${amount} by ${method}. This adds a permanent receipt. It does not charge a card.`,
                confirmLabel: "Record payment",
              }))
            )
              return
            submit(
              () =>
                collectServicePayment({
                  orgId,
                  source,
                  refId,
                  currency,
                  priorCents: paidCents,
                  method,
                  amount,
                }),
              () => setOpen(false),
            )
          }}
        >
          <p className="text-sm break-words">
            {customer} · {formatMoney(dueCents, currency)} due
          </p>
          <Input
            label={`Amount received (${currency})`}
            placeholder={currency === "JPY" ? "0" : "0.00"}
            name="amount"
            type="number"
            inputMode="decimal"
            min={currency === "JPY" ? 1 : 0.01}
            step={currency === "JPY" ? 1 : 0.01}
            max={centsToInput(dueCents)}
            defaultValue={centsToInput(dueCents)}
            required
            hint="Enter a smaller amount for a partial payment."
          />
          <Choice label="Payment method" name="method" defaultValue="cash">
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="other">Other</option>
          </Choice>
          <ErrorText>{formError}</ErrorText>
          <FormActions className="justify-end">
            <DialogClose asChild>
              <CancelButton />
            </DialogClose>
            <SubmitButton pendingLabel="Recording…">Review payment</SubmitButton>
          </FormActions>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
