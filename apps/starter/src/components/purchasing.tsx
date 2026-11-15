"use client"

import {
  CURRENCIES,
  formatMoney,
  formatQuantity,
  lineTotal,
  ORDER_STATUS_LABELS,
  type PurchaseOrderStatus,
  REQUEST_STATUS_LABELS,
  type RequisitionStatus,
} from "@templates/purchasing/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { confirm, prompt } from "@templates/ui/confirm"
import { ErrorText } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  addQuoteAction,
  cancelOrderAction,
  cancelRequestAction,
  chooseQuoteAction,
  closeOrderAction,
  createOrderAction,
  createRequestAction,
  createSupplierAction,
  deleteOrderAction,
  deleteQuoteAction,
  deleteSupplierPriceAction,
  markOrderSentAction,
  ordersFromRequestAction,
  type PurchasingResult,
  receiveGoodsAction,
  returnToSupplierAction,
  setSupplierPriceAction,
  setSupplierRoleAction,
  submitOrderAction,
  submitRequestAction,
  updateOrderAction,
  updateRequestAction,
  updateSupplierAction,
} from "@/app/actions/purchasing"
import { Choice, Input } from "./fields"

type Currency = (typeof CURRENCIES)[number]
type Option = { id: string; name: string }
export type ProductOption = {
  id: string
  sku: string
  name: string
  unit: string
  currency: string
  costCents: number
  preferredSupplierId: string | null
}
export type PriceOption = {
  supplierId: string
  productId: string
  unitCostCents: number
  currency: string
}

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [result, setResult] = useState<PurchasingResult | null>(null)
  const submit = (
    fn: () => Promise<PurchasingResult>,
    onOk?: (r: PurchasingResult & { ok: true }) => void,
  ) =>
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
        onOk?.(r)
        router.refresh()
      }
    })
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {}
  const formError = result && !result.ok ? result.error : null
  return { pending, submit, errors, formError, ok: !!result?.ok }
}

const cents = (c: number) => (c / 100).toFixed(2)
const qty = (milli: number) => String(milli / 1000)
const newKey = () => Math.random().toString(36).slice(2)

// ---------- Badges and tabs ----------

const TONE: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  submitted: "bg-warning/15 text-warning-foreground",
  pending_approval: "bg-warning/15 text-warning-foreground",
  approved: "bg-primary/10 text-primary",
  sent: "bg-primary/10 text-primary",
  partially_received: "bg-warning/15 text-warning-foreground",
  ordered: "bg-success/15 text-success",
  received: "bg-success/15 text-success",
  closed: "bg-muted text-muted-foreground",
  rejected: "bg-danger/10 text-danger",
  cancelled: "bg-muted text-muted-foreground",
}

export function RequestStatus({ status }: { status: RequisitionStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[status],
      )}
    >
      {REQUEST_STATUS_LABELS[status]}
    </span>
  )
}

export function OrderStatus({ status }: { status: PurchaseOrderStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[status],
      )}
    >
      {ORDER_STATUS_LABELS[status]}
    </span>
  )
}

const TABS = [
  { href: "/purchasing", label: "Overview" },
  { href: "/purchasing/requests", label: "Requests" },
  { href: "/purchasing/orders", label: "Orders" },
  { href: "/purchasing/suppliers", label: "Suppliers" },
]

export function PurchasingTabs() {
  const path = usePathname()
  return (
    <nav aria-label="Purchasing" className="flex gap-1 overflow-x-auto border-b text-sm">
      {TABS.map((t) => {
        const active = t.href === "/purchasing" ? path === t.href : path.startsWith(t.href)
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

// ---------- Suppliers ----------

export type SupplierValues = {
  name: string
  email: string
  phone: string
  address: string
  paymentTermsDays: number
  leadTimeDays: number
  currency: string
  taxId: string
  notes: string
}

export function SupplierForm({ id, initial }: { id: string | null; initial: SupplierValues }) {
  const router = useRouter()
  const { pending, submit, errors, formError, ok } = useAction()
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        const input = {
          name: s("name"),
          email: s("email"),
          phone: s("phone"),
          address: s("address"),
          paymentTermsDays: s("paymentTermsDays"),
          leadTimeDays: s("leadTimeDays"),
          currency: s("currency") as Currency,
          taxId: s("taxId"),
          notes: s("notes"),
        }
        submit(
          () => (id ? updateSupplierAction(id, input) : createSupplierAction(input)),
          (r) => {
            if (!id && r.id) router.push(`/purchasing/suppliers/${r.id}`)
          },
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Name"
          name="name"
          defaultValue={initial.name}
          maxLength={120}
          error={errors.name}
        />
        <Input
          label="Email"
          name="email"
          type="email"
          defaultValue={initial.email}
          error={errors.email}
        />
        <Input
          label="Phone"
          name="phone"
          defaultValue={initial.phone}
          maxLength={40}
          error={errors.phone}
        />
        <Input
          label="Tax ID"
          name="taxId"
          defaultValue={initial.taxId}
          maxLength={60}
          error={errors.taxId}
        />
        <Input
          label="Address"
          name="address"
          defaultValue={initial.address}
          maxLength={500}
          className="sm:col-span-2"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label="Pays after (days)"
          name="paymentTermsDays"
          type="number"
          min={0}
          max={365}
          defaultValue={initial.paymentTermsDays}
          error={errors.paymentTermsDays}
        />
        <Input
          label="Delivers in (days)"
          name="leadTimeDays"
          type="number"
          min={0}
          max={365}
          defaultValue={initial.leadTimeDays}
          error={errors.leadTimeDays}
        />
        <Choice label="Currency" name="currency" defaultValue={initial.currency}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
      </div>
      <Input
        label="Notes"
        name="notes"
        defaultValue={initial.notes}
        maxLength={2000}
        error={errors.notes}
      />
      <ErrorText>{Object.keys(errors).length ? null : formError}</ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{id ? "Save" : "Add supplier"}</Button>
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </form>
  )
}

export function SupplierPrices({
  supplierId,
  currency,
  prices,
  products,
  canEdit,
}: {
  supplierId: string
  currency: string
  prices: {
    id: string
    productId: string
    sku: string
    name: string
    unit: string
    unitCostCents: number
    currency: string
    minQtyMilli: number
    leadTimeDays: number | null
  }[]
  products: ProductOption[]
  canEdit: boolean
}) {
  const { pending, submit, errors, formError } = useAction()
  const del = useAction()
  return (
    <div className="grid gap-4">
      {prices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No prices yet. Requests and orders use them to fill in costs.
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {prices.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{p.name}</span>{" "}
                <span className="text-muted-foreground">{p.sku}</span>
              </span>
              <span className="flex items-center gap-3 tabular-nums">
                {formatMoney(p.unitCostCents, p.currency)} / {p.unit}
                {p.minQtyMilli > 0 && (
                  <span className="text-xs text-muted-foreground">
                    min {formatQuantity(p.minQtyMilli, p.unit)}
                  </span>
                )}
                {canEdit && (
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label={`Remove ${p.name}`}
                    disabled={del.pending}
                    onClick={() => del.submit(() => deleteSupplierPriceAction(p.id))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form
          noValidate
          className="grid items-end gap-2 sm:grid-cols-[1fr_7rem_6rem_6rem_auto]"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const f = new FormData(form)
            const s = (k: string) => String(f.get(k) ?? "")
            submit(
              () =>
                setSupplierPriceAction(supplierId, {
                  productId: s("productId"),
                  unitCost: s("unitCost"),
                  currency: s("currency") as Currency,
                  minQty: s("minQty"),
                }),
              () => form.reset(),
            )
          }}
        >
          <Choice label="Product" name="productId" defaultValue="" error={errors.productId}>
            <option value="">Choose…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku})
              </option>
            ))}
          </Choice>
          <Input label="Unit cost" name="unitCost" inputMode="decimal" error={errors.unitCost} />
          <Choice label="Currency" name="currency" defaultValue={currency}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
          <Input label="Min qty" name="minQty" inputMode="decimal" error={errors.minQty} />
          <Button variant="ghost" disabled={pending}>
            Save price
          </Button>
        </form>
      )}
      <ErrorText>{formError ?? del.formError}</ErrorText>
    </div>
  )
}

/** On a customer's page: mark them as someone you also buy from. */
export function SupplierRoleToggle({
  customerId,
  isSupplier,
}: {
  customerId: string
  isSupplier: boolean
}) {
  const { pending, submit, formError } = useAction()
  return (
    <div className="grid gap-1 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-4"
          defaultChecked={isSupplier}
          disabled={pending}
          onChange={(e) => submit(() => setSupplierRoleAction(customerId, e.target.checked))}
        />
        We also buy from them (supplier)
      </label>
      {isSupplier && (
        <Link
          href={`/purchasing/suppliers/${customerId}`}
          className="text-xs underline underline-offset-2"
        >
          Supplier details and prices
        </Link>
      )}
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

// ---------- Line editor (requests and orders) ----------

type LineDraft = {
  key: string
  productId: string
  description: string
  quantity: string
  cost: string
  supplierId: string
}

function LineEditor({
  lines,
  setLines,
  products,
  suppliers,
  prices,
  currency,
  costLabel,
  errors,
  fixedSupplierId,
}: {
  lines: LineDraft[]
  setLines: (fn: (l: LineDraft[]) => LineDraft[]) => void
  products: ProductOption[]
  suppliers?: Option[]
  prices: PriceOption[]
  currency: string
  costLabel: string
  errors: Record<string, string>
  fixedSupplierId?: string
}) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const update = (key: string, patch: Partial<LineDraft>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const suggest = (productId: string, supplierId: string) => {
    const p = byId.get(productId)
    if (!p) return ""
    const price = prices.find(
      (x) => x.productId === productId && x.supplierId === supplierId && x.currency === currency,
    )
    if (price) return cents(price.unitCostCents)
    return p.currency === currency && p.costCents ? cents(p.costCents) : ""
  }
  const total = lines.reduce(
    (n, l) =>
      n +
      lineTotal(Math.round(Number(l.quantity || 0) * 1000), Math.round(Number(l.cost || 0) * 100)),
    0,
  )
  return (
    <div className="grid gap-2">
      {lines.map((l, i) => {
        const p = byId.get(l.productId)
        return (
          <div
            key={l.key}
            className={cn(
              "grid items-end gap-2 rounded-lg border p-2",
              suppliers
                ? "lg:grid-cols-[1.4fr_1fr_6rem_7rem_1fr_auto]"
                : "lg:grid-cols-[1.4fr_1fr_6rem_7rem_auto]",
            )}
          >
            <Choice
              label="Product"
              value={l.productId}
              error={errors[`lines.${i}.productId`]}
              onChange={(e) => {
                const id = e.target.value
                const prod = byId.get(id)
                const supplierId =
                  fixedSupplierId ?? (l.supplierId || prod?.preferredSupplierId || "")
                update(l.key, {
                  productId: id,
                  supplierId,
                  cost: l.cost || suggest(id, supplierId),
                })
              }}
            >
              <option value="">Not stocked (describe it)</option>
              {products.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.sku})
                </option>
              ))}
            </Choice>
            <Input
              label="Description"
              value={l.description}
              placeholder={p?.name ?? "What is it?"}
              maxLength={300}
              onChange={(e) => update(l.key, { description: e.target.value })}
              error={errors[`lines.${i}.description`]}
            />
            <Input
              label={`Qty${p ? ` (${p.unit})` : ""}`}
              value={l.quantity}
              inputMode="decimal"
              onChange={(e) => update(l.key, { quantity: e.target.value })}
              error={errors[`lines.${i}.quantity`]}
            />
            <Input
              label={costLabel}
              value={l.cost}
              inputMode="decimal"
              onChange={(e) => update(l.key, { cost: e.target.value })}
              error={errors[`lines.${i}.estUnitCost`] ?? errors[`lines.${i}.unitCost`]}
            />
            {suppliers && (
              <Choice
                label="Supplier"
                value={l.supplierId}
                error={errors[`lines.${i}.supplierId`]}
                onChange={(e) =>
                  update(l.key, {
                    supplierId: e.target.value,
                    cost: l.productId ? suggest(l.productId, e.target.value) || l.cost : l.cost,
                  })
                }
              >
                <option value="">Decide later</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Choice>
            )}
            <Button
              type="button"
              variant="quiet"
              size="icon"
              aria-label={`Remove item ${i + 1}`}
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            >
              <Trash2 />
            </Button>
          </div>
        )
      })}
      <ErrorText>{errors.lines ?? null}</ErrorText>
      <div className="flex flex-wrap items-center justify-between gap-2">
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
                cost: "",
                supplierId: fixedSupplierId ?? "",
              },
            ])
          }
        >
          <Plus /> Add an item
        </Button>
        <p className="text-sm">
          Total <span className="font-semibold tabular-nums">{formatMoney(total, currency)}</span>
        </p>
      </div>
    </div>
  )
}

const draftLines = <
  T extends { productId: string | null; description: string; quantityMilli: number },
>(
  rows: T[],
  cost: (r: T) => number,
  supplier?: (r: T) => string | null,
): LineDraft[] =>
  rows.length
    ? rows.map((r) => ({
        key: newKey(),
        productId: r.productId ?? "",
        description: r.description,
        quantity: qty(r.quantityMilli),
        cost: cents(cost(r)),
        supplierId: supplier?.(r) ?? "",
      }))
    : [{ key: newKey(), productId: "", description: "", quantity: "1", cost: "", supplierId: "" }]

// ---------- Requests ----------

export type RequestValues = {
  title: string
  reason: string
  departmentId: string
  neededBy: string
  currency: string
  lines: {
    productId: string | null
    description: string
    quantityMilli: number
    estUnitCostCents: number
    supplierId: string | null
  }[]
}

export function RequestEditor({
  id,
  initial,
  products,
  suppliers,
  departments,
  prices,
}: {
  id: string | null
  initial: RequestValues
  products: ProductOption[]
  suppliers: Option[]
  departments: Option[]
  prices: PriceOption[]
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  const [currency, setCurrency] = useState(initial.currency)
  const [lines, setLines] = useState(() =>
    draftLines(
      initial.lines,
      (l) => l.estUnitCostCents,
      (l) => l.supplierId,
    ),
  )
  const send = (form: HTMLFormElement, andSubmit: boolean) => {
    const f = new FormData(form)
    const s = (k: string) => String(f.get(k) ?? "")
    const input = {
      title: s("title"),
      reason: s("reason"),
      departmentId: s("departmentId"),
      neededBy: s("neededBy"),
      currency: currency as Currency,
      lines: lines.map((l) => ({
        productId: l.productId,
        description: l.description,
        quantity: l.quantity,
        estUnitCost: l.cost,
        supplierId: l.supplierId,
      })),
    }
    submit(() => (id ? updateRequestAction(id, input) : createRequestAction(input, andSubmit)))
  }
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        send(e.currentTarget, submitter?.value === "submit")
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="What for"
          name="title"
          defaultValue={initial.title}
          maxLength={200}
          error={errors.title}
          className="sm:col-span-2"
        />
        <Input
          label="Needed by"
          name="neededBy"
          type="date"
          defaultValue={initial.neededBy}
          error={errors.neededBy}
        />
        <Choice label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
        {departments.length > 0 && (
          <Choice
            label="Department"
            name="departmentId"
            defaultValue={initial.departmentId}
            error={errors.departmentId}
          >
            <option value="">None</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Choice>
        )}
        <Input
          label="Why"
          name="reason"
          defaultValue={initial.reason}
          maxLength={2000}
          error={errors.reason}
          className="sm:col-span-3"
        />
      </div>
      <LineEditor
        lines={lines}
        setLines={setLines}
        products={products}
        suppliers={suppliers}
        prices={prices}
        currency={currency}
        costLabel="Est. unit cost"
        errors={errors}
      />
      <ErrorText>
        {Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      </ErrorText>
      <div className="flex flex-wrap items-center gap-2">
        {id ? (
          <Button disabled={pending}>Save</Button>
        ) : (
          <>
            <Button name="action" value="submit" disabled={pending}>
              Send for approval
            </Button>
            <Button name="action" value="draft" variant="ghost" disabled={pending}>
              Save as draft
            </Button>
          </>
        )}
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </form>
  )
}

export function RequestActions({
  id,
  status,
  canEdit,
}: {
  id: string
  status: RequisitionStatus
  canEdit: boolean
}) {
  const { pending, submit, formError } = useAction()
  if (!canEdit) return null
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap gap-2">
        {status === "draft" && (
          <Button disabled={pending} onClick={() => submit(() => submitRequestAction(id))}>
            Send for approval
          </Button>
        )}
        {["draft", "submitted", "approved"].includes(status) && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({
                  title: "Cancel this request?",
                  tone: "danger",
                  confirmLabel: "Yes, cancel",
                  cancelLabel: "Keep it",
                })
              )
                submit(() => cancelRequestAction(id))
            }}
          >
            Cancel request
          </Button>
        )}
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

// ---------- Quotes ----------

export function QuoteForm({
  requestId,
  lines,
  suppliers,
  currency,
}: {
  requestId: string
  lines: {
    id: string
    description: string
    quantityMilli: number
    unit: string
    estUnitCostCents: number
  }[]
  suppliers: Option[]
  currency: string
}) {
  const { pending, submit, errors, formError } = useAction()
  const [prices, setPrices] = useState<Record<string, string>>({})
  const total = lines.reduce(
    (n, l) => n + lineTotal(l.quantityMilli, Math.round(Number(prices[l.id] || 0) * 100)),
    0,
  )
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const s = (k: string) => String(f.get(k) ?? "")
        submit(
          () =>
            addQuoteAction(requestId, {
              supplierId: s("supplierId"),
              reference: s("reference"),
              validUntil: s("validUntil"),
              leadTimeDays: s("leadTimeDays"),
              prices: lines.map((l) => ({ requestLineId: l.id, unitCost: prices[l.id] ?? "" })),
            }),
          () => {
            form.reset()
            setPrices({})
          },
        )
      }}
    >
      <div className="grid gap-2 sm:grid-cols-4">
        <Choice
          label="Supplier"
          name="supplierId"
          defaultValue=""
          error={errors.supplierId}
          className="sm:col-span-2"
        >
          <option value="">Choose…</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Choice>
        <Input label="Their reference" name="reference" maxLength={80} />
        <Input label="Valid until" name="validUntil" type="date" />
      </div>
      <div className="grid gap-2">
        {lines.map((l, i) => (
          <div key={l.id} className="grid grid-cols-[1fr_8rem] items-end gap-2">
            <p className="pb-2 text-sm">
              {l.description}{" "}
              <span className="text-muted-foreground">
                × {formatQuantity(l.quantityMilli, l.unit)}
              </span>
            </p>
            <Input
              label="Unit price"
              inputMode="decimal"
              value={prices[l.id] ?? ""}
              placeholder={cents(l.estUnitCostCents)}
              onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))}
              error={errors[`prices.${i}.unitCost`]}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" disabled={pending}>
          Add quote
        </Button>
        <span className="text-sm">
          Quote total{" "}
          <span className="font-semibold tabular-nums">{formatMoney(total, currency)}</span>
        </span>
      </div>
      <ErrorText>{Object.keys(errors).length ? null : formError}</ErrorText>
    </form>
  )
}

export function QuoteActions({
  quoteId,
  chosen,
  canEdit,
}: {
  quoteId: string
  chosen: boolean
  canEdit: boolean
}) {
  const { pending, submit, formError } = useAction()
  if (!canEdit) return null
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {!chosen && (
        <Button
          size="sm"
          disabled={pending}
          onClick={() => submit(() => chooseQuoteAction(quoteId))}
        >
          Choose
        </Button>
      )}
      <Button
        variant="quiet"
        size="sm"
        disabled={pending}
        onClick={() => submit(() => deleteQuoteAction(quoteId))}
      >
        Remove
      </Button>
      {formError && <span className="w-full text-right text-xs text-danger">{formError}</span>}
    </span>
  )
}

export function OrderFromRequest({
  requestId,
  locations,
}: {
  requestId: string
  locations: Option[]
}) {
  const router = useRouter()
  const { pending, submit, formError } = useAction()
  const [loc, setLoc] = useState(locations.length === 1 ? (locations[0]?.id ?? "") : "")
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Choice
          label="Receive into"
          value={loc}
          onChange={(e) => setLoc(e.target.value)}
          className="min-w-48"
        >
          <option value="">Decide later</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <Button
          disabled={pending}
          onClick={() =>
            submit(
              () => ordersFromRequestAction(requestId, loc),
              (r) => {
                if (r.ids?.length === 1) router.push(`/purchasing/orders/${r.ids[0]}`)
              },
            )
          }
        >
          Create purchase orders
        </Button>
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

// ---------- Orders ----------

export type OrderValues = {
  supplierId: string
  locationId: string
  orderDate: string
  expectedOn: string
  currency: string
  notes: string
  lines: {
    productId: string | null
    description: string
    quantityMilli: number
    unitCostCents: number
  }[]
}

export function PurchaseOrderEditor({
  id,
  initial,
  products,
  suppliers,
  locations,
  prices,
  supplierLocked,
}: {
  id: string | null
  initial: OrderValues
  products: ProductOption[]
  suppliers: (Option & { currency: string | null })[]
  locations: Option[]
  prices: PriceOption[]
  supplierLocked?: boolean
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  const [currency, setCurrency] = useState(initial.currency)
  const [supplierId, setSupplierId] = useState(initial.supplierId)
  const [lines, setLines] = useState(() => draftLines(initial.lines, (l) => l.unitCostCents))
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        const input = {
          supplierId,
          locationId: s("locationId"),
          orderDate: s("orderDate"),
          expectedOn: s("expectedOn"),
          currency: currency as Currency,
          notes: s("notes"),
          lines: lines.map((l) => ({
            productId: l.productId,
            description: l.description,
            quantity: l.quantity,
            unitCost: l.cost,
          })),
        }
        submit(() => (id ? updateOrderAction(id, input) : createOrderAction(input)))
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Choice
          label="Supplier"
          value={supplierId}
          disabled={supplierLocked}
          error={errors.supplierId}
          className="sm:col-span-2"
          onChange={(e) => {
            setSupplierId(e.target.value)
            const s = suppliers.find((x) => x.id === e.target.value)
            if (s?.currency) setCurrency(s.currency)
          }}
        >
          <option value="">Choose a supplier…</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Choice>
        <Choice
          label="Receive into"
          name="locationId"
          defaultValue={initial.locationId}
          error={errors.locationId}
        >
          <option value="">Decide before sending</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <Choice label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
        <Input
          label="Order date"
          name="orderDate"
          type="date"
          defaultValue={initial.orderDate}
          error={errors.orderDate}
        />
        <Input
          label="Expected"
          name="expectedOn"
          type="date"
          defaultValue={initial.expectedOn}
          error={errors.expectedOn}
        />
        <Input
          label="Notes for the supplier"
          name="notes"
          defaultValue={initial.notes}
          maxLength={2000}
          className="sm:col-span-2"
        />
      </div>
      <LineEditor
        lines={lines}
        setLines={setLines}
        products={products}
        prices={prices}
        currency={currency}
        costLabel="Unit cost"
        errors={errors}
        fixedSupplierId={supplierId}
      />
      <ErrorText>
        {Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      </ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{id ? "Save" : "Create order"}</Button>
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </form>
  )
}

export function PurchaseOrderActions({
  id,
  status,
  canOrder,
  hasArrivals,
}: {
  id: string
  status: PurchaseOrderStatus
  canOrder: boolean
  hasArrivals: boolean
}) {
  const { pending, submit, formError } = useAction()
  if (!canOrder) return null
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "draft" && (
          <Button disabled={pending} onClick={() => submit(() => submitOrderAction(id))}>
            Submit for approval
          </Button>
        )}
        {status === "approved" && (
          <Button disabled={pending} onClick={() => submit(() => markOrderSentAction(id))}>
            Mark as sent
          </Button>
        )}
        {(status === "partially_received" || status === "received") && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({
                  title: "Close this order?",
                  description: "Nothing more will be received against it.",
                  tone: "danger",
                  confirmLabel: "Close order",
                })
              )
                submit(() => closeOrderAction(id))
            }}
          >
            Close order
          </Button>
        )}
        {!hasArrivals && !["received", "closed", "cancelled"].includes(status) && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Why are you cancelling this order?",
                label: "Reason",
                tone: "danger",
                confirmLabel: "Yes, cancel",
                cancelLabel: "Keep it",
              })
              if (reason) submit(() => cancelOrderAction(id, reason))
            }}
          >
            Cancel order
          </Button>
        )}
        {status === "draft" && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({
                  title: "Delete this draft?",
                  tone: "danger",
                  confirmLabel: "Delete",
                })
              )
                submit(() => deleteOrderAction(id))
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

type ReceivableLine = {
  id: string
  description: string
  unit: string
  quantityMilli: number
  acceptedMilli: number
  rejectedMilli: number
  returnedRejectedMilli: number
  returnedStockMilli: number
  productId: string | null
}

export function ReceiveForm({
  orderId,
  lines,
  locations,
  defaultLocationId,
  qc,
  partial,
}: {
  orderId: string
  lines: ReceivableLine[]
  locations: Option[]
  defaultLocationId: string | null
  qc: boolean
  partial: boolean
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  // One key per form: a double click or a retry records one delivery.
  const [key, setKey] = useState(() => crypto.randomUUID())
  const due = lines.filter((l) => l.quantityMilli > l.acceptedMilli)
  const [values, setValues] = useState<
    Record<string, { accepted: string; rejected: string; reason: string }>
  >(() =>
    Object.fromEntries(
      due.map((l) => [
        l.id,
        { accepted: qty(l.quantityMilli - l.acceptedMilli), rejected: "", reason: "" },
      ]),
    ),
  )
  if (!due.length)
    return <p className="text-sm text-muted-foreground">Everything on this order has arrived.</p>
  const set = (
    id: string,
    patch: Partial<{ accepted: string; rejected: string; reason: string }>,
  ) =>
    setValues((v) => ({
      ...v,
      [id]: { accepted: "", rejected: "", reason: "", ...v[id], ...patch },
    }))
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        submit(
          () =>
            receiveGoodsAction(orderId, {
              locationId: s("locationId"),
              receivedOn: s("receivedOn"),
              deliveryNote: s("deliveryNote"),
              idempotencyKey: key,
              lines: due
                .map((l) => ({
                  lineId: l.id,
                  accepted: values[l.id]?.accepted || "0",
                  rejected: values[l.id]?.rejected || "0",
                  rejectReason: values[l.id]?.reason ?? "",
                }))
                .filter((l) => Number(l.accepted) > 0 || Number(l.rejected) > 0),
            }),
          () => setKey(crypto.randomUUID()),
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Choice
          label="Into"
          name="locationId"
          defaultValue={defaultLocationId ?? ""}
          error={errors.locationId}
        >
          <option value="">Choose…</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <Input
          label="Received on"
          name="receivedOn"
          type="date"
          defaultValue={new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())}
          error={errors.receivedOn}
        />
        <Input label="Delivery note no." name="deliveryNote" maxLength={80} />
      </div>
      <div className="grid gap-2">
        {due.map((l) => {
          const i = due.findIndex((x) => x.id === l.id)
          return (
            <div
              key={l.id}
              className={cn(
                "grid items-end gap-2 rounded-lg border p-2",
                qc ? "sm:grid-cols-[1fr_7rem_7rem_1fr]" : "sm:grid-cols-[1fr_8rem]",
              )}
            >
              <p className="pb-2 text-sm">
                {l.description}{" "}
                <span className="text-muted-foreground">
                  · {formatQuantity(l.quantityMilli - l.acceptedMilli, l.unit)} due
                </span>
              </p>
              <Input
                label="Accepted"
                inputMode="decimal"
                value={values[l.id]?.accepted ?? ""}
                onChange={(e) => set(l.id, { accepted: e.target.value })}
                error={errors[`lines.${i}.accepted`]}
              />
              {qc && (
                <>
                  <Input
                    label="Rejected"
                    inputMode="decimal"
                    value={values[l.id]?.rejected ?? ""}
                    onChange={(e) => set(l.id, { rejected: e.target.value })}
                    error={errors[`lines.${i}.rejected`]}
                  />
                  <Input
                    label="Why rejected"
                    value={values[l.id]?.reason ?? ""}
                    maxLength={300}
                    onChange={(e) => set(l.id, { reason: e.target.value })}
                    error={errors[`lines.${i}.rejectReason`]}
                  />
                </>
              )}
            </div>
          )
        })}
      </div>
      {!partial && (
        <p className="text-xs text-muted-foreground">
          This business takes deliveries in full: every item must arrive at once.
        </p>
      )}
      <ErrorText>{Object.keys(errors).length ? (errors.lines ?? null) : formError}</ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Recording…" : "Record delivery"}</Button>
        {ok && <span className="text-sm text-success">Recorded and put into stock</span>}
      </div>
    </form>
  )
}

export function ReturnForm({
  orderId,
  lines,
  locations,
  defaultLocationId,
}: {
  orderId: string
  lines: ReceivableLine[]
  locations: Option[]
  defaultLocationId: string | null
}) {
  const { pending, submit, errors, formError } = useAction()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, { rejected: string; fromStock: string }>>({})
  const returnable = lines.filter(
    (l) => l.rejectedMilli > l.returnedRejectedMilli || l.acceptedMilli > l.returnedStockMilli,
  )
  if (!returnable.length) return null
  if (!open)
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Return goods to the supplier
      </Button>
    )
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        submit(
          () =>
            returnToSupplierAction(orderId, {
              reason: String(f.get("reason") ?? ""),
              locationId: String(f.get("locationId") ?? ""),
              lines: returnable.map((l) => ({
                lineId: l.id,
                rejected: values[l.id]?.rejected || "0",
                fromStock: values[l.id]?.fromStock || "0",
              })),
            }),
          () => {
            setOpen(false)
            setValues({})
          },
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <Input label="Why" name="reason" maxLength={500} error={errors.reason} />
        <Choice
          label="Stock leaves from"
          name="locationId"
          defaultValue={defaultLocationId ?? ""}
          error={errors.locationId}
        >
          <option value="">Choose…</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
      </div>
      {returnable.map((l, i) => {
        const rej = l.rejectedMilli - l.returnedRejectedMilli
        const stock = l.acceptedMilli - l.returnedStockMilli
        return (
          <div
            key={l.id}
            className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_8rem_8rem]"
          >
            <p className="pb-2 text-sm">{l.description}</p>
            <Input
              label={`Rejected (${formatQuantity(rej, l.unit)})`}
              inputMode="decimal"
              disabled={rej <= 0}
              value={values[l.id]?.rejected ?? ""}
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  [l.id]: { fromStock: "", ...v[l.id], rejected: e.target.value },
                }))
              }
              error={errors[`lines.${i}.rejected`]}
            />
            <Input
              label={`From stock (${formatQuantity(stock, l.unit)})`}
              inputMode="decimal"
              disabled={stock <= 0}
              value={values[l.id]?.fromStock ?? ""}
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  [l.id]: { rejected: "", ...v[l.id], fromStock: e.target.value },
                }))
              }
              error={errors[`lines.${i}.fromStock`]}
            />
          </div>
        )
      })}
      <ErrorText>{Object.keys(errors).length ? (errors.lines ?? null) : formError}</ErrorText>
      <div className="flex gap-2">
        <Button disabled={pending}>Send back</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
