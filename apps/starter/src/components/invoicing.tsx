"use client"

import {
  CURRENCIES,
  computeTotals,
  formatMoney,
  type InvoiceInput,
  MAX_LINES,
  METHOD_LABELS,
  PAYMENT_METHODS,
  type PaymentInput,
  parsePercent,
  parseQuantity,
  parseSignedMoney,
  type SettingsInput,
} from "@templates/invoicing/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { type ConfirmOptions, confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  Choice,
  control,
  ErrorText,
  FormFooter,
  Input,
  Select,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { notifyAction, toast } from "@templates/ui/toast"
import { ArrowDown, ArrowUp, Check, Copy, Plus, Trash2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  convertQuoteAction,
  deleteDraftAction,
  deletePaymentAction,
  duplicateInvoiceAction,
  type InvoiceResult,
  recordPaymentAction,
  remindInvoiceAction,
  saveDraftAction,
  saveSettingsAction,
  sendInvoiceAction,
  setQuoteStatusAction,
  voidInvoiceAction,
} from "@/app/actions/invoicing"
import { DocumentLink } from "@/components/document-link"
import { EditorCancel } from "./editor-cancel"
import { useCreationHost } from "./quick-create-context"
import { useModuleAction } from "./use-module-action"

type Customer = { businessRef?: string | null; id: string; name: string; email: string | null }

// ---------- Editor ----------

type LineDraft = {
  key: string
  description: string
  quantity: string
  unitPrice: string
  taxRate: string
}
export type DraftValues = {
  customerId: string
  issueDate: string
  dueOn: string
  currency: string
  notes: string
  terms: string
  lines: Omit<LineDraft, "key">[]
}

const newKey = () => Math.random().toString(36).slice(2)

/** Draft quote/invoice editor. Totals use the exact functions the server stores. */
export function InvoiceEditor({
  id,
  kind,
  initial,
  customers,
  defaultTaxRate,
  canDelete,
  fromOrder = false,
}: {
  id: string | null
  kind: "quote" | "invoice"
  initial: DraftValues
  customers: Customer[]
  defaultTaxRate: string
  fromOrder?: boolean
  canDelete: boolean
}) {
  const router = useRouter()
  const { pending, submit, errors, formError } = useModuleAction<InvoiceResult>()
  const quick = useCreationHost(pending)
  const [lines, setLines] = useState<LineDraft[]>(() =>
    (initial.lines.length
      ? initial.lines
      : [{ description: "", quantity: "1", unitPrice: "", taxRate: defaultTaxRate }]
    ).map((l) => ({ ...l, key: newKey() })),
  )
  const [currency, setCurrency] = useState(initial.currency)
  const [deleting, startDelete] = useTransition()

  const preview = computeTotals(
    lines.map((l) => ({
      quantityMilli: parseQuantity(l.quantity || "1") ?? 0,
      unitPriceCents: parseSignedMoney(l.unitPrice || "0") ?? 0,
      taxRateBp: parsePercent(l.taxRate || "0") ?? 0,
    })),
  )
  const money = (c: number) => formatMoney(c, currency)
  const update = (key: string, patch: Partial<LineDraft>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const move = (i: number, d: -1 | 1) =>
    setLines((ls) => {
      const next = [...ls]
      const [it] = next.splice(i, 1)
      if (it) next.splice(i + d, 0, it)
      return next
    })
  const lineError = (i: number, f: string) => errors[`lines.${i}.${f}`]

  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const input = {
          customerId: fromOrder ? initial.customerId : String(f.get("customerId") ?? ""),
          issueDate: String(f.get("issueDate") ?? ""),
          dueOn: String(f.get("dueOn") ?? ""),
          currency,
          notes: String(f.get("notes") ?? ""),
          terms: String(f.get("terms") ?? ""),
          lines: lines.map(({ key: _key, ...l }) => l),
        } as InvoiceInput // The server re-validates everything.
        submit(
          () => saveDraftAction(id, kind, input, quick?.orgId),
          (r) => {
            if (quick && r.id) quick.created(r.id)
            else if (!id && r.id) router.push(`/invoices/${r.id}`)
          },
        )
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Choice
          label="Customer"
          name="customerId"
          disabled={fromOrder}
          defaultValue={initial.customerId}
          className="sm:col-span-2"
        >
          <option value="">Choose a customer…</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.businessRef && " · " + c.businessRef}
            </option>
          ))}
        </Choice>
        <Input label="Issue date" name="issueDate" type="date" defaultValue={initial.issueDate} />
        <Input
          label={kind === "quote" ? "Valid until" : "Due date"}
          name="dueOn"
          type="date"
          defaultValue={initial.dueOn}
        />
      </div>

      <div className="grid gap-2">
        {fromOrder ? (
          <div className="grid gap-2 text-sm">
            <p className="text-muted-foreground">
              The customer, items and currency come from the sales order. You can edit dates, notes
              and terms here.
            </p>
            <ul className="divide-y">
              {lines.map((l, index) => (
                <li key={l.key} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{l.description}</span>
                  <span className="tabular-nums">
                    {l.quantity} × {money(preview.lines[index]?.unitPriceCents ?? 0)} · {l.taxRate}%
                    tax
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            {" "}
            <div className="hidden grid-cols-[minmax(0,1fr)_5rem_7rem_5rem_7rem_4.5rem] gap-2 px-1 text-xs font-medium text-muted-foreground @min-[43rem]:grid">
              <span>Description</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Price</span>
              <span className="text-right">Tax %</span>
              <span className="text-right">Amount</span>
              <span />
            </div>
            <ol className="grid gap-3 @min-[43rem]:gap-2">
              {lines.map((l, i) => {
                const amount = preview.lines[i]?.amountCents ?? 0
                return (
                  <li
                    key={l.key}
                    className="grid grid-cols-3 gap-2 rounded-lg border p-3 @min-[43rem]:grid-cols-[minmax(0,1fr)_5rem_7rem_5rem_7rem_4.5rem] @min-[43rem]:items-start @min-[43rem]:border-0 @min-[43rem]:p-0"
                  >
                    <div className="col-span-3 @min-[43rem]:col-span-1">
                      <textarea
                        aria-label={`Line ${i + 1} description`}
                        rows={1}
                        value={l.description}
                        maxLength={500}
                        placeholder="What you're charging for"
                        aria-invalid={!!lineError(i, "description") || undefined}
                        onChange={(e) => update(l.key, { description: e.target.value })}
                        className={cn(control, "min-h-9 py-2 field-sizing-content")}
                      />
                      {lineError(i, "description") && (
                        <span className="text-xs text-danger">{lineError(i, "description")}</span>
                      )}
                    </div>
                    {(
                      [
                        ["quantity", "Qty", "1"],
                        ["unitPrice", "Price", "0.00"],
                        ["taxRate", "Tax %", "0"],
                      ] as const
                    ).map(([f, labelText, ph]) => (
                      <label
                        key={f}
                        className="grid gap-1 text-xs text-muted-foreground @min-[43rem]:block"
                      >
                        <span className="@min-[43rem]:sr-only">{labelText}</span>
                        <input
                          aria-label={`Line ${i + 1} ${labelText}`}
                          inputMode="decimal"
                          value={l[f]}
                          placeholder={ph}
                          aria-invalid={!!lineError(i, f) || undefined}
                          onChange={(e) => update(l.key, { [f]: e.target.value })}
                          className={cn(
                            control,
                            "h-9 text-right text-foreground tabular-nums @max-[18rem]:px-1.5",
                          )}
                        />
                        {lineError(i, f) && <span className="text-danger">{lineError(i, f)}</span>}
                      </label>
                    ))}
                    <p className="col-span-2 self-center text-sm tabular-nums @min-[43rem]:col-span-1 @min-[43rem]:pt-2 @min-[43rem]:text-right">
                      <span className="text-muted-foreground @min-[43rem]:hidden">Amount </span>
                      {money(amount)}
                    </p>
                    <div className="flex justify-end gap-0.5 @min-[43rem]:pt-0.5">
                      <button
                        type="button"
                        aria-label={`Move line ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                        className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move line ${i + 1} down`}
                        disabled={i === lines.length - 1}
                        onClick={() => move(i, 1)}
                        className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove line ${i + 1}`}
                        disabled={lines.length === 1}
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-danger disabled:opacity-30"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ol>
          </>
        )}
        {errors.lines && <span className="text-sm text-danger">{errors.lines}</span>}
        <div className="flex flex-wrap items-start justify-between gap-4">
          {!fromOrder && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={lines.length >= MAX_LINES}
              onClick={() =>
                setLines((ls) => [
                  ...ls,
                  {
                    key: newKey(),
                    description: "",
                    quantity: "1",
                    unitPrice: "",
                    taxRate: defaultTaxRate,
                  },
                ])
              }
            >
              <Plus /> Add line
            </Button>
          )}
          <dl className="ml-auto grid min-w-56 grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right">{money(preview.subtotalCents)}</dd>
            <dt className="text-muted-foreground">Tax</dt>
            <dd className="text-right">{money(preview.taxCents)}</dd>
            <dt className="border-t pt-1 font-semibold">Total</dt>
            <dd className="border-t pt-1 text-right font-semibold">{money(preview.totalCents)}</dd>
            <dt className="sr-only">Currency</dt>
            <dd className="col-span-2 pt-1">
              <Select
                aria-label="Currency"
                disabled={fromOrder}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className={cn(control, "h-8 w-full px-2 text-xs")}
              >
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </dd>
          </dl>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {(["notes", "terms"] as const).map((f) => (
          <Textarea
            key={f}
            label={f === "notes" ? "Notes for the customer" : "Terms"}
            error={errors[f]}
            name={f}
            rows={3}
            maxLength={2000}
            defaultValue={initial[f]}
            placeholder={
              f === "notes" ? "Thank you for your business!" : "Payment due within 30 days."
            }
          />
        ))}
      </div>

      <FormFooter
        error={Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      >
        {id && canDelete && (
          <Button
            type="button"
            variant="danger"
            className="mr-auto"
            disabled={pending || deleting}
            onClick={async () => {
              if (
                !(await confirm({
                  title: "Delete this draft?",
                  tone: "danger",
                  confirmLabel: "Delete",
                }))
              )
                return
              startDelete(async () => {
                await notifyAction(() => deleteDraftAction(id))
              })
            }}
          >
            <Trash2 /> Delete draft
          </Button>
        )}
        {!id && <EditorCancel href={kind === "quote" ? "/invoices?kind=quote" : "/invoices"} />}
        <SubmitButton disabled={pending || deleting}>
          {id || quick ? "Save draft" : `Create ${kind}`}
        </SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

// ---------- Actions on a document ----------

function ActionButton({
  label,
  run,
  confirmText,
  variant = "ghost",
  onDone,
}: {
  label: string
  run: () => Promise<InvoiceResult>
  confirmText?: string | ConfirmOptions
  variant?: "primary" | "ghost" | "danger"
  onDone?: (r: InvoiceResult & { ok: true }) => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant={variant}
      disabled={pending}
      onClick={async () => {
        if (confirmText && !(await confirm(confirmText))) return
        start(async () => {
          const r = await notifyAction(run)
          if (r) onDone?.(r)
          router.refresh()
        })
      }}
    >
      {label}
    </Button>
  )
}

export function DocumentActions({
  id,
  version,
  kind,
  state,
  number,
  hasEmail,
  shareUrl,
  convertedToId,
  can,
}: {
  id: string
  kind: "quote" | "invoice"
  state: string
  version: string
  number: string | null
  hasEmail: boolean
  shareUrl: string | null
  convertedToId: string | null
  can: { send: boolean; void: boolean; write: boolean }
}) {
  const router = useRouter()
  const [copied, setCopied] = useState(false)
  const go = (r: InvoiceResult & { ok: true }) => r.id && router.push(`/invoices/${r.id}`)
  const draft = state === "draft"
  const unpaid = kind === "invoice" && ["open", "partial", "overdue"].includes(state)
  const liveQuote = kind === "quote" && ["sent", "accepted", "expired"].includes(state)
  return (
    <div className="flex flex-wrap gap-2">
      <DocumentLink kind="invoice" id={id} />
      {draft && can.send && (
        <>
          {hasEmail && (
            <ActionButton
              variant="primary"
              label="Send by email"
              confirmText={{
                title: `Send this ${kind} to the customer?`,
                description: "It gets a number and can’t be edited after sending.",
                confirmLabel: "Send by email",
              }}
              run={() => sendInvoiceAction(id, true, version)}
            />
          )}
          <ActionButton
            variant={hasEmail ? "ghost" : "primary"}
            label={hasEmail ? "Finalize without email" : `Finalize ${kind}`}
            confirmText={{
              title: `Finalize this ${kind}?`,
              description: "It gets a number and can’t be edited after finalizing.",
              confirmLabel: `Finalize ${kind}`,
            }}
            run={() => sendInvoiceAction(id, false, version)}
          />
        </>
      )}
      {shareUrl && (
        <>
          <Button
            variant="ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(shareUrl)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
          </Button>
        </>
      )}
      {unpaid && can.send && hasEmail && (
        <ActionButton
          label="Send reminder"
          run={() => remindInvoiceAction(id)}
          confirmText={{ title: "Email a payment reminder?", confirmLabel: "Send reminder" }}
        />
      )}
      {liveQuote && can.send && !convertedToId && (
        <ActionButton
          variant="primary"
          label="Convert to invoice"
          confirmText={{
            title: "Convert this quote to an invoice?",
            confirmLabel: "Convert to invoice",
          }}
          run={() => convertQuoteAction(id)}
          onDone={go}
        />
      )}
      {convertedToId && (
        <a
          href={`/invoices/${convertedToId}`}
          className="inline-flex h-9 items-center px-2 text-sm underline"
        >
          View invoice
        </a>
      )}
      {kind === "quote" && state === "sent" && can.send && (
        <ActionButton
          label="Mark declined"
          confirmText={{
            title: "Mark this quote declined?",
            confirmLabel: "Mark declined",
            tone: "danger",
          }}
          run={() => setQuoteStatusAction(id, false)}
        />
      )}
      {!draft && can.write && (
        <ActionButton label="Duplicate" run={() => duplicateInvoiceAction(id)} onDone={go} />
      )}
      {!draft && state !== "void" && can.void && (
        <ActionButton
          variant="danger"
          label="Void"
          confirmText={{
            title: `Void ${number}?`,
            description: "It stays on record as void and can't be undone.",
            tone: "danger",
            confirmLabel: "Void",
          }}
          run={() => voidInvoiceAction(id)}
        />
      )}
    </div>
  )
}

// ---------- Payments ----------

export function PaymentForm({
  invoiceId,
  label,
  paidOn,
  balance,
  currency,
}: {
  invoiceId: string
  label: string
  paidOn: string
  balance: number
  currency: string
}) {
  const { pending, submit, errors, formError } = useModuleAction<InvoiceResult>()
  const [paymentId] = useState(() => crypto.randomUUID())
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const v = Object.fromEntries(new FormData(e.currentTarget)) as unknown as PaymentInput
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Record payment?",
            description: `Apply ${currency} ${v.amount} to ${label}${v.reference ? ` (reference: ${v.reference})` : ""}.`,
            confirmLabel: "Record payment",
          }))
        )
          return
        submit(
          () => recordPaymentAction(invoiceId, { ...v, paymentId, expectedBalanceCents: balance }),
          () => toast.success("Payment recorded."),
        )
      }}
    >
      <div className="grid gap-3">
        <Input
          label={`Amount (${currency})`}
          name="amount"
          inputMode="decimal"
          defaultValue={(balance / 100).toFixed(2)}
        />
        <Input label="Date" name="paidOn" type="date" defaultValue={paidOn} />
        <Choice label="Method" name="method" defaultValue="bank_transfer">
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABELS[m]}
            </option>
          ))}
        </Choice>
        <Input label="Reference" name="reference" maxLength={100} placeholder="Optional" />
      </div>
      <ErrorText>{formError}</ErrorText>
      <FormFooter>
        <SubmitButton pendingLabel="Recording…">Record payment</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function DeletePaymentButton({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      aria-label="Remove payment"
      disabled={pending}
      onClick={async () => {
        if (
          !(await confirm({
            title: "Remove this payment?",
            description: "The balance goes back up.",
            tone: "danger",
            confirmLabel: "Remove",
          }))
        )
          return
        start(async () => {
          await notifyAction(() => deletePaymentAction(id), "Payment removed")
          router.refresh()
        })
      }}
      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-danger"
    >
      <X className="size-3.5" />
    </button>
  )
}

// ---------- Settings ----------

export function SettingsForm({ initial }: { initial: Record<keyof SettingsInput, string> }) {
  const { pending, submit, errors, formError } = useModuleAction<InvoiceResult>()
  const [saved, setSaved] = useState(false)
  const area = (
    name: keyof SettingsInput,
    labelText: string,
    placeholder: string,
    hint?: string,
  ) => (
    <Textarea
      label={labelText}
      placeholder={placeholder}
      error={errors[name]}
      hint={hint}
      name={name}
      rows={3}
      maxLength={1000}
      defaultValue={initial[name]}
    />
  )
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-5"
      onChange={() => setSaved(false)}
      onSubmit={async (e) => {
        e.preventDefault()
        const v = Object.fromEntries(new FormData(e.currentTarget)) as unknown as SettingsInput
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Update invoicing settings?",
            description: "These settings apply to future documents.",
            confirmLabel: "Save settings",
          }))
        )
          return
        submit(
          () => saveSettingsAction(v),
          () => setSaved(true),
        )
      }}
    >
      <div className="grid min-w-0 gap-6 @[50rem]:grid-cols-2">
        <div className="grid min-w-0 content-start gap-6">
          <section className="grid gap-4 @[25rem]:grid-cols-2">
            <h2 className="col-span-full font-semibold">Document numbering</h2>
            <Input
              label="Invoice prefix"
              placeholder="INV-"
              name="invoicePrefix"
              defaultValue={initial.invoicePrefix}
            />
            <Input
              label="Next invoice number"
              placeholder="1"
              name="nextInvoiceNumber"
              type="number"
              min={1}
              defaultValue={initial.nextInvoiceNumber}
              hint="Can only go up, so numbers are never reused."
            />
            <Input
              label="Quote prefix"
              placeholder="QT-"
              name="quotePrefix"
              defaultValue={initial.quotePrefix}
            />
            <Input
              label="Next quote number"
              placeholder="1"
              name="nextQuoteNumber"
              type="number"
              min={1}
              defaultValue={initial.nextQuoteNumber}
            />
          </section>
          <section className="grid gap-4 border-t pt-5 @[25rem]:grid-cols-2">
            <h2 className="col-span-full font-semibold">Payment defaults</h2>
            <Input
              label="Payment due after (days)"
              placeholder="30"
              name="defaultDueDays"
              type="number"
              min={0}
              defaultValue={initial.defaultDueDays}
            />
            <Input
              label="Default tax rate (%)"
              placeholder="0"
              name="defaultTaxRate"
              inputMode="decimal"
              defaultValue={initial.defaultTaxRate}
            />
            <Choice
              className="col-span-full"
              label="Default currency"
              name="defaultCurrency"
              defaultValue={initial.defaultCurrency}
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Choice>
          </section>
        </div>
        <section className="grid min-w-0 content-start gap-4 border-t pt-5 @[50rem]:border-t-0 @[50rem]:border-l @[50rem]:pt-0 @[50rem]:pl-6">
          <h2 className="font-semibold">Document details</h2>
          <Input
            label="Business name on documents"
            placeholder="Your business name"
            name="businessName"
            defaultValue={initial.businessName}
          />
          {area(
            "businessDetails",
            "Your address and tax number",
            "Business address and tax ID",
            "Shown under your name on every document.",
          )}
          {area(
            "paymentInstructions",
            "How to pay",
            "Bank details or payment link",
            "Bank details, payment link or other instructions. Shown on invoices.",
          )}
          {area("footer", "Footer", "Thank you for your business!")}
        </section>
      </div>
      <FormFooter saved={saved} error={formError}>
        <SubmitButton>Save settings</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}
