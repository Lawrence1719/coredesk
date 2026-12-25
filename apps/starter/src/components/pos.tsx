"use client"

import {
  CURRENCIES,
  formatMoney,
  formatQuantity,
  parseQuantity,
  refundAmount,
  TENDER_LABELS,
  TENDERS,
} from "@templates/pos/definitions"
import { Button } from "@templates/ui/button"
import { ConfirmButton, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  FormActions,
  FormFooter,
  Input,
  SubmitButton,
} from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import Link from "next/link"
import { useRef, useState } from "react"
import {
  createCatalogItemAction,
  type PosResult,
  refundAction,
  savePosSettingsAction,
  saveRegisterAction,
  setRegisterStatusAction,
  startTrackingAction,
} from "@/app/actions/pos"
import type { FieldData } from "@/lib/custom-fields"
import { CustomFields, collectFields } from "./custom-fields"
import { useModuleAction } from "./use-module-action"

type Option = { id: string; name: string }

// ---------- Refunds ----------

type RefundLine = {
  id: string
  description: string
  unit: string | null
  quantityMilli: number
  totalCents: number
  refundedQtyMilli: number
  refundedCents: number
  productId: string | null
}

/** Pick what's coming back; the amount is worked out the same way the server will. */
export function RefundForm({
  saleId,
  lines,
  currency,
  registers,
  defaultTender,
  defaultRegisterId,
}: {
  saleId: string
  lines: RefundLine[]
  currency: string
  registers: Option[]
  defaultTender: string
  /** The register the sale was rung up on, when it's still active. */
  defaultRegisterId?: string
}) {
  const { pending, submit, errors, formError, reset } = useModuleAction<PosResult>()
  const open = lines.filter((l) => l.quantityMilli > l.refundedQtyMilli)
  const [qty, setQty] = useState<Record<string, string>>({})
  const [shown, setShown] = useState(false)
  // The server's `lines.<n>` errors point into the list that was sent.
  const [sent, setSent] = useState<string[]>([])
  const picked = open
    .map((l) => ({ l, q: parseQuantity(qty[l.id] ?? "") }))
    .filter((x): x is { l: RefundLine; q: number } => x.q !== null)
  const amount = picked.reduce(
    (s, { l, q }) => s + refundAmount(l, Math.min(q, l.quantityMilli - l.refundedQtyMilli)),
    0,
  )
  const hasProducts = picked.some(({ l }) => l.productId)

  if (!open.length) return null
  if (!shown)
    return (
      <Button variant="ghost" onClick={() => setShown(true)}>
        Refund items
      </Button>
    )

  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-4 rounded-xl border p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const chosen = open
          .map((l) => ({ lineId: l.id, quantity: (qty[l.id] ?? "").trim() }))
          .filter((x) => x.quantity && x.quantity !== "0")
        if (
          !(await confirmForm(e.currentTarget, {
            title: `Refund ${formatMoney(amount, currency)}?`,
            description:
              f.get("restock") === "on"
                ? "Eligible products will return to stock when the refund is completed."
                : "No products will return to stock.",
            confirmLabel: "Submit refund",
            tone: "danger",
          }))
        )
          return
        setSent(chosen.map((c) => c.lineId))
        submit(
          () =>
            refundAction(saleId, {
              registerId: String(f.get("registerId") ?? ""),
              tender: String(f.get("tender") ?? "") as (typeof TENDERS)[number],
              reason: String(f.get("reason") ?? ""),
              restock: f.get("restock") === "on",
              lines: chosen,
            }),
          () => {
            setQty({})
            setShown(false)
            reset()
          },
        )
      }}
    >
      <h2 className="font-semibold">Refund</h2>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="pb-2 font-medium">Item</th>
            <th className="pb-2 text-right font-medium">Can refund</th>
            <th className="w-28 pb-2 text-right font-medium">Quantity</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {open.map((l) => {
            const left = l.quantityMilli - l.refundedQtyMilli
            const err = Object.entries(errors).find(
              ([k]) => k.startsWith("lines.") && sent[Number(k.split(".")[1])] === l.id,
            )?.[1]
            return (
              <tr key={l.id}>
                <td className="py-2">{l.description}</td>
                <td className="py-2 text-right tabular-nums text-muted-foreground">
                  {formatQuantity(left)}
                  {l.unit ? ` ${l.unit}` : ""}
                </td>
                <td className="py-2 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <input
                      aria-label={`Quantity of ${l.description} to refund`}
                      aria-invalid={!!err || undefined}
                      inputMode="decimal"
                      placeholder="0"
                      value={qty[l.id] ?? ""}
                      onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))}
                      className="h-8 w-16 rounded-md border bg-transparent px-2 text-right tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-danger"
                    />
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline"
                      onClick={() => setQty((q) => ({ ...q, [l.id]: String(left / 1000) }))}
                    >
                      All
                    </button>
                  </div>
                  {err && <p className="mt-1 text-xs text-danger">{err}</p>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice label="Money goes back as" name="tender" defaultValue={defaultTender}>
          {TENDERS.map((t) => (
            <option key={t} value={t}>
              {TENDER_LABELS[t]}
            </option>
          ))}
        </Choice>
        <Choice
          label="From register"
          name="registerId"
          defaultValue={
            registers.some((r) => r.id === defaultRegisterId) ? defaultRegisterId : registers[0]?.id
          }
          error={errors.registerId}
        >
          {registers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Choice>
        <Input
          label="Reason"
          placeholder="Reason for the refund"
          name="reason"
          maxLength={300}
          className="sm:col-span-2"
        />
      </div>
      {hasProducts && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="restock" defaultChecked className="size-4" />
          Put the items back in stock at that register's location
        </label>
      )}
      <ErrorText>{formError ?? errors.lines}</ErrorText>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">
          Refund <span className="font-semibold tabular-nums">{formatMoney(amount, currency)}</span>
        </p>
        <div className="flex gap-2">
          <CancelButton variant="ghost" onClick={() => setShown(false)} />
          <SubmitButton pendingLabel="Submitting…" disabled={picked.length === 0}>
            Submit refund
          </SubmitButton>
        </div>
      </div>
    </ActionForm>
  )
}

// ---------- Setup ----------

export function PosSettingsForm({
  initial,
  staffEnabled,
}: {
  staffEnabled: boolean
  initial: {
    receiptPrefix: string
    currency: string
    taxRate: string
    pricesIncludeTax: boolean
    requireClockIn: boolean
    maxDiscount: string
    timeZone: string
    receiptHeader: string
    receiptFooter: string
  }
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<PosResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Update POS settings?",
            description: "The new settings will apply to future sales.",
            confirmLabel: "Save settings",
          }))
        )
          return
        submit(() =>
          savePosSettingsAction({
            receiptPrefix: s("receiptPrefix"),
            currency: s("currency") as (typeof CURRENCIES)[number],
            taxRate: s("taxRate"),
            pricesIncludeTax: f.get("pricesIncludeTax") === "on",
            requireClockIn: f.get("requireClockIn") === "on",
            maxDiscount: s("maxDiscount"),
            timeZone: s("timeZone"),
            receiptHeader: s("receiptHeader"),
            receiptFooter: s("receiptFooter"),
          }),
        )
      }}
    >
      <div className="grid min-w-0 gap-6 @[56rem]:grid-cols-[3fr_2fr]">
        <section className="grid min-w-0 content-start gap-5">
          <div>
            <h2 className="font-semibold">Till settings</h2>
            <p className="text-sm text-muted-foreground">
              The till only shows products priced in this currency.
            </p>
          </div>
          <div className="grid gap-4 @[38rem]:grid-cols-2">
            <Choice label="Currency" name="currency" defaultValue={initial.currency}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Choice>
            <Input
              label="Time zone"
              placeholder="Asia/Manila"
              name="timeZone"
              defaultValue={initial.timeZone}
              hint="Used to group sales by day, e.g. Asia/Manila"
            />
            <Input
              label="Tax rate (%)"
              placeholder="0"
              name="taxRate"
              inputMode="decimal"
              defaultValue={initial.taxRate}
            />
            <Input
              label="Max discount without a manager (%)"
              placeholder="10"
              name="maxDiscount"
              inputMode="decimal"
              defaultValue={initial.maxDiscount}
            />
          </div>
          <div className="grid gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="pricesIncludeTax"
                defaultChecked={initial.pricesIncludeTax}
                className="size-4 shrink-0"
              />
              Shelf prices already include tax
            </label>
            {(staffEnabled || initial.requireClockIn) && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="requireClockIn"
                  defaultChecked={initial.requireClockIn}
                  className="size-4 shrink-0"
                />
                {staffEnabled
                  ? "Only people clocked in under Staff can use the till"
                  : "Staff is disabled. Clear the clock-in requirement to resume sales."}
              </label>
            )}
          </div>
        </section>
        <section className="grid min-w-0 content-start gap-4 border-t pt-6 @[56rem]:border-t-0 @[56rem]:border-l @[56rem]:pt-0 @[56rem]:pl-6">
          <div className="mb-1">
            <h2 className="font-semibold">Receipt details</h2>
            <p className="text-sm text-muted-foreground">
              Choose what appears on printed receipts.
            </p>
          </div>
          <Input
            label="Receipt number prefix"
            placeholder="POS-"
            name="receiptPrefix"
            defaultValue={initial.receiptPrefix}
            maxLength={10}
          />
          <Input
            label="Receipt header"
            placeholder="Address, phone or tax ID"
            name="receiptHeader"
            defaultValue={initial.receiptHeader}
            maxLength={300}
            hint="Address, phone or tax ID printed at the top"
          />
          <Input
            label="Receipt footer"
            placeholder="Thank you for shopping with us!"
            name="receiptFooter"
            defaultValue={initial.receiptFooter}
            maxLength={300}
            hint="Returns policy or a thank-you line"
          />
        </section>
      </div>
      <ErrorText>{formError}</ErrorText>
      <FormFooter saved={ok}>
        <SubmitButton>Save settings</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function RegisterForm({
  id,
  name,
  locationId,
  locations,
  onDone,
}: {
  id: string | null
  name?: string
  locationId?: string | null
  locations: Option[]
  onDone?: () => void
}) {
  const { pending, submit, errors, formError } = useModuleAction<PosResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid min-w-0 gap-4 @[38rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @[38rem]:items-start"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        submit(
          () =>
            saveRegisterAction(id, {
              name: String(f.get("name") ?? ""),
              locationId: String(f.get("locationId") ?? ""),
            }),
          () => {
            if (!id) form.reset()
            onDone?.()
          },
        )
      }}
    >
      <Input
        label="Register name"
        placeholder="Front counter"
        name="name"
        defaultValue={name}
        maxLength={60}
      />
      <Choice label="Sells stock from" name="locationId" defaultValue={locationId ?? ""}>
        <option value="">No stock tracking</option>
        {locationId && !locations.some((l) => l.id === locationId) && (
          <option value={locationId}>Current stock location (unavailable)</option>
        )}
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </Choice>
      <SubmitButton className="@[38rem]:mt-6.5">{id ? "Save" : "Add register"}</SubmitButton>
      {formError && (
        <div className="col-span-full">
          <ErrorText>{formError}</ErrorText>
        </div>
      )}
    </ActionForm>
  )
}

export function RegisterRow({
  register,
  locations,
}: {
  register: {
    id: string
    name: string
    status: string
    locationId: string | null
    locationName: string
    shiftId: string | null
  }
  locations: Option[]
}) {
  const [editing, setEditing] = useState(false)
  const { pending, submit, formError } = useModuleAction<PosResult>()
  const archived = register.status === "archived"
  return (
    <li className="grid min-w-0 gap-3 py-3 [overflow-wrap:anywhere]">
      {editing ? (
        <RegisterForm
          id={register.id}
          name={register.name}
          locationId={register.locationId}
          locations={locations}
          onDone={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-medium">
              {register.name}
              {archived && <span className="ml-2 text-xs text-muted-foreground">Archived</span>}
            </p>
            <p className="text-sm text-muted-foreground">
              {register.locationName}
              {register.shiftId ? " · shift open" : ""}
            </p>
          </div>
          <div className="flex gap-1.5">
            {!archived && (
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            <ConfirmButton
              confirmation={{
                title: `${!archived ? "Archive" : "Restore"} ${register.name}?`,
                confirmLabel: !archived ? "Archive" : "Restore",
                tone: !archived ? "danger" : "default",
              }}
              variant="ghost"
              size="sm"
              disabled={pending}
              onConfirm={() => submit(() => setRegisterStatusAction(register.id, !archived))}
            >
              {archived ? "Restore" : "Archive"}
            </ConfirmButton>
          </div>
        </div>
      )}
      <ErrorText>{formError}</ErrorText>
    </li>
  )
}

/** The till currency is resolved on the server, not supplied by the browser. */
export function CatalogItemForm({ currency, custom }: { currency: string; custom: FieldData }) {
  const requestId = useRef<string | null>(null)
  const { pending, submit, errors, formError } = useModuleAction<PosResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const val = (key: string) => String(data.get(key) ?? "")
        submit(
          () =>
            createCatalogItemAction(
              {
                name: val("name"),
                sku: val("sku"),
                kind: val("kind") === "service" ? "service" : "good",
                unit: val("unit"),
                price: val("price"),
                barcode: val("barcode"),
              },
              currency,
              custom.orgId,
              collectFields(custom, data),
              (requestId.current ??= crypto.randomUUID()),
            ),
          (result) => {
            requestId.current = null
            form.reset()
            toast.success("Item added to the till · " + result.sku)
          },
        )
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2 @[48rem]:grid-cols-3">
        <Input label="Item name" placeholder="e.g. Gift wrapping" name="name" maxLength={120} />
        <Input
          label="SKU"
          placeholder="Automatic on save"
          hint="Leave blank or enter an existing SKU."
          name="sku"
          maxLength={40}
        />
        <Input
          label="Barcode (optional)"
          placeholder="Scan or enter barcode"
          name="barcode"
          maxLength={64}
        />
        <Choice name="kind" label="Item type" defaultValue="service">
          <option value="service">Service</option>
          <option value="good">Untracked good</option>
        </Choice>
        <Input
          label="Unit"
          placeholder="e.g. each"
          name="unit"
          defaultValue="each"
          maxLength={12}
        />
        <Input label={`Price (${currency})`} name="price" inputMode="decimal" />
      </div>
      <CustomFields data={custom} />
      <ErrorText>{formError}</ErrorText>
      <FormActions className="justify-between">
        <Link className="text-sm font-medium underline underline-offset-4" href="/pos/catalog">
          Manage items
        </Link>
        <SubmitButton pendingLabel="Adding…">Add item</SubmitButton>
      </FormActions>
    </ActionForm>
  )
}

export function StartTrackingForm({
  custom,
  items,
  locations,
  currency,
}: {
  custom: FieldData
  items: Option[]
  locations: Option[]
  currency: string
}) {
  const { pending, submit, formError, errors } = useModuleAction<PosResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      className="flex min-w-0 flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const data = new FormData(form)
        const value = (name: string) => String(data.get(name) ?? "")
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Start tracking stock?",
            description: `Opening count: ${value("counted") || "0"}.`,
            confirmLabel: "Start tracking",
          }))
        )
          return
        submit(
          () =>
            startTrackingAction(
              {
                itemId: value("itemId"),
                locationId: value("locationId"),
                counted: value("counted"),
                cost: value("cost"),
              },
              custom.orgId,
              collectFields(custom, data),
            ),
          () => {
            form.reset()
            toast.success("Stock tracking started")
          },
        )
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Choice label="Untracked good" name="itemId" required defaultValue="">
          <option value="">Choose a good</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Choice>
        <Choice label="Opening location" name="locationId" required defaultValue="">
          <option value="">Choose a location</option>
          {locations.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Choice>
        <Input placeholder="0" name="counted" label="Physical count" required inputMode="decimal" />
        <Input name="cost" label={"Unit cost (" + currency + ")"} required inputMode="decimal" />
      </div>
      <CustomFields data={custom} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" required />I verified this count and understand tracking cannot be
        reversed.
      </label>
      <ErrorText>{formError}</ErrorText>
      <FormActions className="justify-end">
        <SubmitButton className="w-full sm:w-auto">Start stock tracking</SubmitButton>
      </FormActions>
    </ActionForm>
  )
}
