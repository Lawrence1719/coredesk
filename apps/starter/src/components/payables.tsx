"use client"

import {
  BILL_STATUS_LABELS,
  type BillStatus,
  CURRENCIES,
  formatMoney,
  lineTotal,
  METHOD_LABELS,
  PAYMENT_METHODS,
} from "@templates/payables/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ConfirmButton, confirm, confirmForm, prompt } from "@templates/ui/confirm"
import { ActionForm, Choice, ErrorText, FormActions, Input, SubmitButton } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"
import {
  applyCreditAction,
  createBillAction,
  createCreditAction,
  deleteBillAction,
  deletePaymentAction,
  type PayablesResult,
  payBillAction,
  releaseHoldAction,
  submitBillAction,
  updateBillAction,
  voidBillAction,
} from "@/app/actions/payables"
import { BusinessStatus } from "@/components/business-status"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type Currency = (typeof CURRENCIES)[number]

const cents = (c: number) => (c / 100).toFixed(2)
const todayLocal = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())
const newKey = () => Math.random().toString(36).slice(2)

export function BillStatusBadge({ status }: { status: BillStatus }) {
  return (
    <BusinessStatus status={status} tone={status === "approved" ? "active" : undefined}>
      {BILL_STATUS_LABELS[status]}
    </BusinessStatus>
  )
}

const TABS = [
  { href: "/payables", label: "Overview" },
  { href: "/payables/bills", label: "Bills" },
  { href: "/payables/payments", label: "Payments" },
  { href: "/payables/credits", label: "Credits" },
]

export function PayablesTabs() {
  const path = usePathname()
  return (
    <nav aria-label="Bills to pay" className="flex gap-1 overflow-x-auto border-b text-sm">
      {TABS.map((t) => {
        const active = t.href === "/payables" ? path === t.href : path.startsWith(t.href)
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 whitespace-nowrap",
              active
                ? "border-primary font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}

// ---------- Bill editor ----------

export type BillValues = {
  supplierId: string
  supplierRef: string
  purchaseOrderId: string
  billDate: string
  dueDate: string
  currency: string
  tax: string
  notes: string
  lines: {
    purchaseOrderLineId: string | null
    productId: string | null
    description: string
    unit: string
    quantityMilli: number
    unitCostCents: number
  }[]
}

type LineDraft = {
  key: string
  purchaseOrderLineId: string | null
  productId: string | null
  description: string
  unit: string
  quantity: string
  cost: string
}

export function BillEditor({
  id,
  initial,
  suppliers,
  orderNumber,
}: {
  id: string | null
  initial: BillValues
  suppliers: { id: string; name: string }[]
  /** Set when the bill is against an order: lines come from it. */
  orderNumber?: string | null
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<PayablesResult>()
  const [currency, setCurrency] = useState(initial.currency)
  const [tax, setTax] = useState(initial.tax)
  const [lines, setLines] = useState<LineDraft[]>(() =>
    initial.lines.length
      ? initial.lines.map((l) => ({
          key: newKey(),
          purchaseOrderLineId: l.purchaseOrderLineId,
          productId: l.productId,
          description: l.description,
          unit: l.unit,
          quantity: String(l.quantityMilli / 1000),
          cost: cents(l.unitCostCents),
        }))
      : [
          {
            key: newKey(),
            purchaseOrderLineId: null,
            productId: null,
            description: "",
            unit: "pcs",
            quantity: "1",
            cost: "",
          },
        ],
  )
  const update = (key: string, patch: Partial<LineDraft>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const subtotal = lines.reduce(
    (n, l) =>
      n +
      lineTotal(Math.round(Number(l.quantity || 0) * 1000), Math.round(Number(l.cost || 0) * 100)),
    0,
  )
  const total = subtotal + Math.round(Number(tax || 0) * 100)
  const send = async (form: HTMLFormElement, andSubmit: boolean) => {
    const f = new FormData(form)
    const s = (k: string) => String(f.get(k) ?? "")
    const input = {
      supplierId: initial.purchaseOrderId ? initial.supplierId : s("supplierId"),
      supplierRef: s("supplierRef"),
      purchaseOrderId: initial.purchaseOrderId,
      billDate: s("billDate"),
      dueDate: s("dueDate"),
      currency: currency as Currency,
      tax,
      notes: s("notes"),
      lines: lines.map((l) => ({
        purchaseOrderLineId: l.purchaseOrderLineId,
        productId: l.productId,
        description: l.description,
        quantity: l.quantity,
        unitCost: l.cost,
      })),
    }
    if (
      andSubmit &&
      !(await confirmForm(form, {
        title: "Submit this bill?",
        description: `${formatMoney(total, currency)} · The bill will be submitted for approval or payment.`,
        confirmLabel: "Submit bill",
      }))
    )
      return
    submit(() => (id ? updateBillAction(id, input) : createBillAction(input, andSubmit)))
  }
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        send(e.currentTarget, submitter?.value === "submit")
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Choice
          label="Supplier"
          name="supplierId"
          defaultValue={initial.supplierId}
          disabled={!!initial.purchaseOrderId}
          className="sm:col-span-2"
        >
          <option value="">Choose a supplier…</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Choice>
        <Input
          label="Their invoice no."
          name="supplierRef"
          defaultValue={initial.supplierRef}
          maxLength={80}
        />
        <Choice
          label="Currency"
          value={currency}
          disabled={!!initial.purchaseOrderId}
          onChange={(e) => setCurrency(e.target.value)}
          error={errors.currency}
        >
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
        <Input label="Bill date" name="billDate" type="date" defaultValue={initial.billDate} />
        <Input
          label="Due"
          name="dueDate"
          type="date"
          defaultValue={initial.dueDate}
          hint="Empty: from the payment terms"
        />
        <Input
          label="Notes"
          name="notes"
          defaultValue={initial.notes}
          maxLength={2000}
          className="sm:col-span-2"
        />
      </div>
      {orderNumber && (
        <p className="text-sm text-muted-foreground">
          Against {orderNumber}. Quantities start at what arrived and isn&apos;t billed yet.
        </p>
      )}
      <div className="grid gap-2">
        {lines.map((l, i) => (
          <div
            key={l.key}
            className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_7rem_8rem_auto]"
          >
            <Input
              label="Item"
              value={l.description}
              maxLength={300}
              readOnly={!!l.purchaseOrderLineId}
              onChange={(e) => update(l.key, { description: e.target.value })}
              error={errors[`lines.${i}.description`] ?? errors[`lines.${i}.purchaseOrderLineId`]}
            />
            <Input
              label={`Qty${l.purchaseOrderLineId ? ` (${l.unit})` : ""}`}
              value={l.quantity}
              inputMode="decimal"
              onChange={(e) => update(l.key, { quantity: e.target.value })}
              error={errors[`lines.${i}.quantity`]}
            />
            <Input
              label="Unit price"
              value={l.cost}
              inputMode="decimal"
              onChange={(e) => update(l.key, { cost: e.target.value })}
              error={errors[`lines.${i}.unitCost`]}
            />
            <Button
              type="button"
              variant="quiet"
              size="icon"
              aria-label={`Remove line ${i + 1}`}
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <ErrorText>{errors.lines ?? null}</ErrorText>
        <div className="flex flex-wrap items-end justify-between gap-3">
          {!initial.purchaseOrderId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setLines((ls) => [
                  ...ls,
                  {
                    key: newKey(),
                    purchaseOrderLineId: null,
                    productId: null,
                    description: "",
                    unit: "pcs",
                    quantity: "1",
                    cost: "",
                  },
                ])
              }
            >
              <Plus /> Add a line
            </Button>
          ) : (
            <span />
          )}
          <div className="grid w-full max-w-xs gap-1 text-sm">
            <p className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="tabular-nums">{formatMoney(subtotal, currency)}</span>
            </p>
            <Input
              label="Tax"
              value={tax}
              inputMode="decimal"
              onChange={(e) => setTax(e.target.value)}
              error={errors.tax}
            />
            <p className="flex justify-between font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{formatMoney(total, currency)}</span>
            </p>
          </div>
        </div>
      </div>
      <ErrorText>
        {Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      </ErrorText>
      <div className="flex flex-wrap items-center gap-2">
        {id ? (
          <SubmitButton>Save</SubmitButton>
        ) : (
          <>
            <SubmitButton pendingLabel="Sending…" name="action" value="submit">
              Check and send for approval
            </SubmitButton>
            <SubmitButton name="action" value="draft" variant="ghost">
              Save as draft
            </SubmitButton>
            <EditorCancel href="/payables/bills" />
          </>
        )}
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </ActionForm>
  )
}

// ---------- Bill actions ----------

export function BillActions({
  id,
  status,
  canWrite,
  canManage,
  hasMoney,
}: {
  id: string
  status: BillStatus
  canWrite: boolean
  canManage: boolean
  hasMoney: boolean
}) {
  const { pending, submit, formError } = useModuleAction<PayablesResult>()
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {canWrite && (status === "draft" || status === "on_hold") && (
          <ConfirmButton
            confirmation={{
              title: "Submit this bill?",
              description: "The bill will enter the payment or approval workflow.",
              confirmLabel: "Submit bill",
            }}
            disabled={pending}
            onConfirm={() => submit(() => submitBillAction(id))}
          >
            {status === "on_hold" ? "Check again" : "Check and send for approval"}
          </ConfirmButton>
        )}
        {canManage && status !== "void" && !hasMoney && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Why are you voiding this bill?",
                label: "Reason",
                tone: "danger",
                confirmLabel: "Yes, cancel",
                cancelLabel: "Keep it",
              })
              if (reason) submit(() => voidBillAction(id, reason))
            }}
          >
            Void
          </Button>
        )}
        {canWrite && status === "draft" && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({
                  title: "Delete this draft bill?",
                  tone: "danger",
                  confirmLabel: "Delete",
                })
              )
                submit(() => deleteBillAction(id))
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

export function ReleaseHold({ id }: { id: string }) {
  const { pending, submit, errors, formError } = useModuleAction<PayablesResult>()
  const [note, setNote] = useState("")
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Input
          label="Why it's fine anyway"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          error={errors.note}
          className="min-w-0 flex-1"
        />
        <ConfirmButton
          confirmation={{
            title: "Release the payment hold?",
            description: note,
            confirmLabel: "Release hold",
            tone: "danger",
          }}
          disabled={pending}
          onConfirm={() => submit(() => releaseHoldAction(id, note))}
        >
          Release to approval
        </ConfirmButton>
      </div>
      <ErrorText>{errors.note ? null : formError}</ErrorText>
    </div>
  )
}

export function PayForm({
  billId,
  billLabel,
  paidOn,
  dueCents,
  currency,
}: {
  billId: string
  billLabel: string
  paidOn: string
  dueCents: number
  currency: string
}) {
  const { pending, submit, errors, formError } = useModuleAction<PayablesResult>()
  const [key] = useState(() => crypto.randomUUID())
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Record bill payment?",
            description: `Apply ${currency} ${s("amount")} to ${billLabel}${s("reference").trim() ? ` (reference: ${s("reference").trim()})` : ""}.`,
            confirmLabel: "Record payment",
          }))
        )
          return
        submit(
          () =>
            payBillAction(billId, {
              amount: s("amount"),
              expectedDueCents: dueCents,
              paidOn: s("paidOn"),
              method: s("method") as (typeof PAYMENT_METHODS)[number],
              reference: s("reference"),
              idempotencyKey: key,
            }),
          () => toast.success("Payment recorded."),
        )
      }}
    >
      <div className="grid gap-2 sm:grid-cols-4">
        <Input
          label={`Amount (${currency})`}
          name="amount"
          inputMode="decimal"
          defaultValue={cents(dueCents)}
        />
        <Input label="Paid on" name="paidOn" type="date" defaultValue={paidOn} />
        <Choice label="How" name="method" defaultValue="bank_transfer">
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABELS[m]}
            </option>
          ))}
        </Choice>
        <Input label="Reference" name="reference" maxLength={80} />
      </div>
      <ErrorText>{formError}</ErrorText>
      <FormActions>
        <SubmitButton pendingLabel="Recording…">Record payment</SubmitButton>
      </FormActions>
    </ActionForm>
  )
}

export function DeletePayment({ id }: { id: string }) {
  const { pending, submit, formError } = useModuleAction<PayablesResult>()
  return (
    <>
      <Button
        variant="quiet"
        size="sm"
        disabled={pending}
        onClick={async () => {
          if (
            await confirm({
              title: "Remove this payment?",
              description: "The money goes back on the ledger as a correction.",
              tone: "danger",
              confirmLabel: "Remove",
            })
          )
            submit(() => deletePaymentAction(id))
        }}
      >
        Remove
      </Button>
      {formError && <span className="text-xs text-danger">{formError}</span>}
    </>
  )
}

export function ApplyCredit({
  billId,
  credits,
}: {
  billId: string
  credits: { id: string; number: string; leftCents: number; currency: string; reason: string }[]
}) {
  const { pending, submit, formError } = useModuleAction<PayablesResult>()
  const [creditId, setCreditId] = useState(credits[0]?.id ?? "")
  if (!credits.length) return null
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Choice
          label="Use a credit"
          value={creditId}
          onChange={(e) => setCreditId(e.target.value)}
          className="min-w-64"
        >
          {credits.map((c) => (
            <option key={c.id} value={c.id}>
              {c.number} · {formatMoney(c.leftCents, c.currency)} left · {c.reason}
            </option>
          ))}
        </Choice>
        <ConfirmButton
          confirmation={{
            title: "Apply supplier credit?",
            description: `Use credit ${credits.find((c) => c.id === creditId)?.number} to reduce the balance of this bill.`,
            confirmLabel: "Apply credit",
          }}
          variant="ghost"
          disabled={pending}
          onConfirm={() => submit(() => applyCreditAction(creditId, billId))}
        >
          Apply credit
        </ConfirmButton>
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

export function CreditForm({
  suppliers,
  returns,
  currency,
}: {
  suppliers: { id: string; name: string }[]
  returns: {
    id: string
    number: string
    supplierId: string
    supplierName: string
    totalCents: number
    currency: string
  }[]
  currency: string
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<PayablesResult>()
  const [returnId, setReturnId] = useState("")
  const ret = returns.find((r) => r.id === returnId)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const s = (k: string) => String(f.get(k) ?? "")
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Record supplier credit?",
            description: `${ret?.currency ?? s("currency")} ${s("amount")} · ${s("reason")}`,
            confirmLabel: "Record credit",
          }))
        )
          return
        submit(
          () =>
            createCreditAction({
              supplierId: ret?.supplierId ?? s("supplierId"),
              returnId,
              amount: s("amount"),
              currency: (ret?.currency ?? s("currency")) as Currency,
              reason: s("reason"),
              supplierRef: s("supplierRef"),
              creditedOn: s("creditedOn"),
            }),
          () => {
            form.reset()
            setReturnId("")
          },
        )
      }}
    >
      {returns.length > 0 && (
        <Choice
          label="For a return"
          value={returnId}
          onChange={(e) => setReturnId(e.target.value)}
          error={errors.returnId}
        >
          <option value="">Not for a return</option>
          {returns.map((r) => (
            <option key={r.id} value={r.id}>
              {r.number} · {r.supplierName} · {formatMoney(r.totalCents, r.currency)}
            </option>
          ))}
        </Choice>
      )}
      {!ret && (
        <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
          <Choice label="Supplier" name="supplierId" defaultValue="">
            <option value="">Choose…</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Choice>
          <Choice label="Currency" name="currency" defaultValue={currency}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          label="Amount"
          name="amount"
          inputMode="decimal"
          placeholder={ret ? cents(ret.totalCents) : ""}
          hint={ret ? "Empty: the return's value" : undefined}
        />
        <Input label="Credited on" name="creditedOn" type="date" defaultValue={todayLocal()} />
        <Input label="Their credit note no." name="supplierRef" maxLength={80} />
      </div>
      <Input label="What for" name="reason" maxLength={500} />
      <ErrorText>{formError}</ErrorText>
      <FormActions>
        <SubmitButton>Record credit</SubmitButton>
        {ok && <span className="text-sm text-success">Recorded</span>}
      </FormActions>
    </ActionForm>
  )
}
