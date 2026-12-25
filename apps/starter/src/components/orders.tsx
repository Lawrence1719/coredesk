"use client"
import type { Address } from "@templates/db/address"

import { formatQuantity } from "@templates/inventory/definitions"
import { parsePercent, parseQuantity, parseSignedMoney } from "@templates/invoicing/definitions"
import type { ShippingShortage } from "@templates/orders"
import {
  CURRENCIES,
  computeTotals,
  formatMoney,
  type OrderInput,
} from "@templates/orders/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ConfirmButton, confirm, prompt } from "@templates/ui/confirm"
import {
  ActionForm,
  Choice,
  control,
  FormActions,
  FormFooter,
  Input,
  Labeled,
  Select,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { Plus, Trash2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  addOrderNoteAction,
  cancelOrderAction,
  confirmOrderAction,
  deleteDraftOrderAction,
  duplicateOrderAction,
  fulfillOrderAction,
  invoiceOrderAction,
  type OrderResult,
  saveOrderAction,
} from "@/app/actions/orders"
import { AddressEditor } from "./address-fields"
import { DocumentLink } from "./document-link"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type Option = { businessRef?: string | null; id: string; name: string }
type ProductOption = { id: string; sku: string; name: string; unit: string; priceCents: number }
type LineDraft = {
  key: string
  productId: string
  description: string
  quantity: string
  unitPrice: string
  taxRate: string
}
export type OrderFormValues = {
  customerId: string
  orderDate: string
  requestedOn: string
  locationId: string
  currency: string
  shippingAddress: string
  notes: string
  lines: Omit<LineDraft, "key">[]
}

const newKey = () => Math.random().toString(36).slice(2)

/** Order editor. Picking a product fills its name and price; totals match what gets stored. */
export function OrderEditor({
  id,
  initial,
  customers,
  products,
  locations,
  available,
  stockErrors,
}: {
  id: string | null
  initial: OrderFormValues
  customers: (Option & { address: string | null; destination?: Address })[]
  products: ProductOption[]
  locations: Option[]
  /** Free stock per line at the order's location, when saved. */
  available?: (string | null)[]
  stockErrors?: Record<string, string>
}) {
  const router = useRouter()
  const { pending, submit, errors: saveErrors, formError } = useModuleAction<OrderResult>()
  const errors = { ...stockErrors, ...saveErrors }
  const [lines, setLines] = useState<LineDraft[]>(() =>
    (initial.lines.length
      ? initial.lines
      : [{ productId: "", description: "", quantity: "1", unitPrice: "", taxRate: "0" }]
    ).map((l) => ({ ...l, key: newKey() })),
  )
  const [editorSite, setEditorSite] = useState(initial.locationId)
  const [currency, setCurrency] = useState(initial.currency)
  const [destination, setDestination] = useState({
    customerId: initial.customerId,
    address: initial.shippingAddress,
  })
  const customer = customers.find((c) => c.id === destination.customerId)
  const shipping = customer?.address === destination.address ? customer?.destination : undefined
  const byId = new Map(products.map((p) => [p.id, p]))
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
  const err = (i: number, f?: string) => errors[f ? `lines.${i}.${f}` : `lines.${i}`]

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
          customerId: String(f.get("customerId") ?? ""),
          orderDate: String(f.get("orderDate") ?? ""),
          requestedOn: String(f.get("requestedOn") ?? ""),
          locationId: String(f.get("locationId") ?? ""),
          currency,
          shippingAddress: String(f.get("shippingAddress") ?? ""),
          notes: String(f.get("notes") ?? ""),
          lines: lines.map(({ key: _k, ...l }) => l),
        } as OrderInput // The server re-validates everything.
        submit(
          () => saveOrderAction(id, input),
          (r) => {
            if (!id && r.id) router.push(`/orders/${r.id}`)
          },
        )
      }}
    >
      <div className="grid gap-4 @min-[28rem]:grid-cols-2 @min-[48rem]:grid-cols-4">
        <Choice
          label="Customer"
          name="customerId"
          defaultValue={initial.customerId}
          className="@min-[28rem]:col-span-2"
          onChange={(e) => {
            const c = customers.find((x) => x.id === e.target.value)
            setDestination({ customerId: e.target.value, address: c?.address ?? "" })
          }}
        >
          <option value="">Choose a customer…</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.businessRef && " · " + c.businessRef}
            </option>
          ))}
        </Choice>
        <Input label="Order date" name="orderDate" type="date" defaultValue={initial.orderDate} />
        <Input
          label="Wanted by"
          name="requestedOn"
          type="date"
          defaultValue={initial.requestedOn}
        />
        <Choice
          label="Planned ship-from location"
          name="locationId"
          value={editorSite}
          onChange={(e) => setEditorSite(e.target.value)}
          className="@min-[28rem]:col-span-2"
        >
          <option value="">Decide when shipping</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <div className="@min-[28rem]:col-span-2 min-w-0">
          <AddressEditor
            key={destination.customerId}
            label="Ship to"
            name="shippingAddress"
            initial={shipping ? [shipping] : undefined}
            legacy={destination.address}
            error={errors.shippingAddress}
          />
        </div>
      </div>

      <div className="grid gap-2">
        <div className="hidden grid-cols-[12rem_minmax(0,1fr)_5rem_7rem_4.5rem_7rem_2rem] gap-2 px-1 text-xs font-medium text-muted-foreground @min-[52rem]:grid">
          <span>Product</span>
          <span>Description</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Price</span>
          <span className="text-right">Tax %</span>
          <span className="text-right">Amount</span>
          <span />
        </div>
        <ol className="grid gap-3 @min-[52rem]:gap-2">
          {lines.map((l, i) => {
            const p = l.productId ? byId.get(l.productId) : undefined
            return (
              <li
                key={l.key}
                className="grid grid-cols-3 gap-2 rounded-lg border p-3 @min-[52rem]:grid-cols-[12rem_minmax(0,1fr)_5rem_7rem_4.5rem_7rem_2rem] @min-[52rem]:items-start @min-[52rem]:border-0 @min-[52rem]:p-0"
              >
                <div className="col-span-3 @min-[52rem]:col-span-1">
                  <Select
                    aria-label={`Line ${i + 1} product`}
                    value={l.productId}
                    className="w-full"
                    onChange={(e) => {
                      const np = byId.get(e.target.value)
                      update(l.key, {
                        productId: e.target.value,
                        ...(np
                          ? { description: np.name, unitPrice: (np.priceCents / 100).toFixed(2) }
                          : {}),
                      })
                    }}
                  >
                    <option value="">No product (service, fee)</option>
                    {products.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} · {pr.sku}
                      </option>
                    ))}
                  </Select>
                  {err(i, "productId") && (
                    <span className="text-xs text-danger">{err(i, "productId")}</span>
                  )}
                </div>
                <div className="col-span-3 @min-[52rem]:col-span-1">
                  <input
                    aria-label={`Line ${i + 1} description`}
                    value={l.description}
                    maxLength={500}
                    placeholder="What's being sold"
                    aria-invalid={!!err(i, "description") || undefined}
                    onChange={(e) => update(l.key, { description: e.target.value })}
                    className={cn(control, "h-9")}
                  />
                  {err(i, "description") && (
                    <span className="text-xs text-danger">{err(i, "description")}</span>
                  )}
                  {err(i) && <span className="text-xs text-danger">{err(i)}</span>}
                  {!err(i) &&
                    p &&
                    editorSite === initial.locationId &&
                    initial.lines[i]?.productId === p.id &&
                    available?.[i] != null && (
                      <span className="text-xs text-muted-foreground">
                        {available[i]} free at the saved location
                      </span>
                    )}
                </div>
                {(
                  [
                    ["quantity", p ? `Qty (${p.unit})` : "Qty", "1"],
                    ["unitPrice", "Price", "0.00"],
                    ["taxRate", "Tax %", "0"],
                  ] as const
                ).map(([f, label, ph]) => (
                  <label
                    key={f}
                    className="grid gap-1 text-xs text-muted-foreground @min-[52rem]:block"
                  >
                    <span className="@min-[52rem]:sr-only">{label}</span>
                    <input
                      aria-label={`Line ${i + 1} ${label}`}
                      inputMode="decimal"
                      value={l[f]}
                      placeholder={ph}
                      aria-invalid={!!err(i, f) || undefined}
                      onChange={(e) => update(l.key, { [f]: e.target.value })}
                      className={cn(
                        control,
                        "h-9 text-right text-foreground tabular-nums @max-[18rem]:px-1.5",
                      )}
                    />
                    {err(i, f) && <span className="text-danger">{err(i, f)}</span>}
                  </label>
                ))}
                <p className="col-span-2 self-center text-sm tabular-nums @min-[52rem]:col-span-1 @min-[52rem]:pt-2 @min-[52rem]:text-right">
                  <span className="text-muted-foreground @min-[52rem]:hidden">Amount </span>
                  {money(preview.lines[i]?.amountCents ?? 0)}
                </p>
                <div className="flex justify-end @min-[52rem]:pt-1">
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
        {errors.lines && <span className="text-sm text-danger">{errors.lines}</span>}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setLines((ls) => [
                ...ls,
                {
                  key: newKey(),
                  productId: "",
                  description: "",
                  quantity: "1",
                  unitPrice: "",
                  taxRate: "0",
                },
              ])
            }
          >
            <Plus /> Add line
          </Button>
          <dl className="grid min-w-56 grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums">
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

      <Textarea
        label="Notes"
        name="notes"
        rows={2}
        maxLength={2000}
        defaultValue={initial.notes}
        placeholder="Delivery instructions, special requests…"
      />

      <FormFooter
        error={Object.keys(saveErrors).length ? "Please fix the highlighted fields." : formError}
      >
        {!id && <EditorCancel href="/orders" />}
        <SubmitButton>{id ? "Save changes" : "Create order"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

// ---------- Workflow actions ----------

export function OrderActions({
  id,
  number,
  version,
  status,
  hasStockLines,
  shortages,
  locationId,
  locations,
  hasInvoice,
  can,
}: {
  id: string
  number: string
  version: string
  status: "draft" | "confirmed" | "fulfilled" | "cancelled"
  hasStockLines: boolean
  shortages: Record<string, ShippingShortage[]>
  locationId: string | null
  locations: Option[]
  hasInvoice: boolean
  can: { write: boolean; confirm: boolean; fulfill: boolean; cancel: boolean; invoice: boolean }
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [shipFrom, setShipFrom] = useState(locationId ?? "")
  const selected = locations.find((l) => l.id === shipFrom)
  const short = selected && shortages[selected.id]
  const [message, setMessage] = useState<string | null>(null)
  const act = (fn: () => Promise<OrderResult>, then?: (r: OrderResult & { ok: true }) => void) =>
    start(async () => {
      setMessage(null)
      const r = await fn()
      if (!r.ok) {
        const lines = r.fieldErrors ? new Set(Object.values(r.fieldErrors)) : []
        setMessage([r.error, ...lines].join(" "))
      } else then?.(r)
      router.refresh()
    })
  return (
    <div className="ml-auto grid min-w-0 justify-items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <DocumentLink kind="order" id={id} />
        {status === "draft" && can.confirm && (
          <ConfirmButton
            confirmation={{
              title: `Confirm order ${number}?`,
              description: hasStockLines
                ? "Confirmation does not reserve stock. Check availability before shipping."
                : "This order will leave draft status.",
              confirmLabel: "Confirm order",
            }}
            disabled={pending}
            onConfirm={() => act(() => confirmOrderAction(id, version))}
          >
            Confirm order
          </ConfirmButton>
        )}
        {status === "confirmed" && can.fulfill && (
          <div className="flex min-w-0 flex-wrap justify-end gap-2">
            {hasStockLines && (
              <Select
                aria-label="Ship from"
                value={shipFrom}
                onChange={(e) => {
                  setShipFrom(e.target.value)
                  setMessage(null)
                }}
                className="w-56 max-w-full"
              >
                <option value="">Ship from…</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {shortages[l.id] ? (shortages[l.id]?.length ? " · Short" : " · Ready") : ""}
                  </option>
                ))}
              </Select>
            )}
            <Button
              disabled={pending || (hasStockLines && (!selected || !!short?.length))}
              onClick={async () => {
                if (
                  !(await confirm({
                    title: `Mark ${number} as fulfilled?`,
                    description: hasStockLines
                      ? `All products will leave ${selected?.name ?? "this location"}. This cannot be undone.`
                      : undefined,
                    confirmLabel: "Mark fulfilled",
                    tone: "danger",
                  }))
                )
                  return
                act(() => fulfillOrderAction(id, shipFrom || null, version))
              }}
            >
              Fulfill
            </Button>
          </div>
        )}
        {(status === "confirmed" || status === "fulfilled") && can.invoice && !hasInvoice && (
          <ConfirmButton
            confirmation={{
              title: `Create an invoice for ${number}?`,
              description:
                "The draft will use the saved order. You’ll need to discard it before changing the order.",
              confirmLabel: "Create invoice",
            }}
            variant="ghost"
            disabled={pending}
            onConfirm={() =>
              act(
                () => invoiceOrderAction(id, version),
                (r) => r.id && router.push(`/invoices/${r.id}`),
              )
            }
          >
            Create invoice
          </ConfirmButton>
        )}
        {can.write && status !== "draft" && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() =>
              act(
                () => duplicateOrderAction(id),
                (r) => r.id && router.push(`/orders/${r.id}`),
              )
            }
          >
            Duplicate
          </Button>
        )}
        {status === "confirmed" && !hasInvoice && can.cancel && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: `Why is ${number} being cancelled?`,
                label: "Reason",
                placeholder: "Reason for cancelling the order",
                required: false,
                tone: "danger",
                confirmLabel: "Yes, cancel",
                cancelLabel: "Keep it",
              })
              if (reason !== null) act(() => cancelOrderAction(id, reason))
            }}
          >
            Cancel order
          </Button>
        )}
        {status === "draft" && can.write && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({
                  title: `Delete draft ${number}?`,
                  tone: "danger",
                  confirmLabel: "Delete",
                })
              )
                act(() => deleteDraftOrderAction(id))
            }}
          >
            <Trash2 /> Delete
          </Button>
        )}
      </div>
      {short && (
        <div className="grid min-w-0 max-w-lg gap-1 text-right text-sm wrap-anywhere">
          <div aria-live="polite" className="grid gap-1">
            {short.length ? (
              <>
                <p className="font-medium">Not enough stock at {selected.name}</p>
                <ul className="grid max-h-40 gap-1 overflow-auto text-muted-foreground tabular-nums">
                  {short.map((s) => (
                    <li key={s.sku} className="wrap-anywhere">
                      <span className="font-medium text-danger">
                        {s.name}
                        {s.sku !== s.name && ` (${s.sku})`}: short{" "}
                        {formatQuantity(s.shortMilli, s.unit)}
                      </span>
                      <br />
                      {formatQuantity(s.freeMilli, s.unit)} free of{" "}
                      {formatQuantity(s.requiredMilli, s.unit)} needed
                      {s.heldMilli > 0 && ` · ${formatQuantity(s.heldMilli, s.unit)} reserved`}
                    </li>
                  ))}
                </ul>
                <p>Choose another location or replenish this one.</p>
              </>
            ) : (
              <p>{selected.name} can fill the saved order. This check does not reserve stock.</p>
            )}
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="justify-self-end"
            disabled={pending}
            onClick={() => {
              setMessage(null)
              start(() => router.refresh())
            }}
          >
            Refresh stock
          </Button>
        </div>
      )}
      {message && (
        <p role="alert" className="max-w-md text-right text-sm text-danger">
          {message}
        </p>
      )}
    </div>
  )
}

export function OrderNoteBox({ id }: { id: string }) {
  const { pending, submit, errors, formError } = useModuleAction<OrderResult>()
  const [key, setKey] = useState(0)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      key={key}
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const body = String(new FormData(e.currentTarget).get("body") ?? "")
        submit(
          () => addOrderNoteAction(id, body),
          () => setKey((k) => k + 1),
        )
      }}
    >
      <textarea
        name="body"
        rows={2}
        maxLength={2000}
        aria-label="Add a note"
        placeholder="Add a note…"
        className={cn(control, "py-2")}
      />
      <FormActions>
        <SubmitButton size="sm" variant="ghost">
          Add note
        </SubmitButton>
        {(errors.body || formError) && (
          <span className="text-xs text-danger">{errors.body ?? formError}</span>
        )}
      </FormActions>
    </ActionForm>
  )
}
