"use client"
import type { Address } from "@templates/db/address"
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
import { ConfirmButton, confirm, confirmForm, prompt } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  FormActions,
  Input,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import { toast } from "@templates/ui/toast"
import { Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState } from "react"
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
import { BusinessStatus } from "@/components/business-status"
import { AddressEditor } from "./address-fields"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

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

const cents = (c: number) => (c / 100).toFixed(2)
const qty = (milli: number) => String(milli / 1000)
const newKey = () => Math.random().toString(36).slice(2)

// ---------- Badges and tabs ----------

export function RequestStatus({ status }: { status: RequisitionStatus }) {
  return <BusinessStatus status={status}>{REQUEST_STATUS_LABELS[status]}</BusinessStatus>
}

export function OrderStatus({ status }: { status: PurchaseOrderStatus }) {
  return <BusinessStatus status={status}>{ORDER_STATUS_LABELS[status]}</BusinessStatus>
}

const TABS = [
  { href: "/purchasing/overview", label: "Overview" },
  { href: "/purchasing", label: "Purchasing desk" },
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
  addressBook?: Address[] | null
  paymentTermsDays: number
  leadTimeDays: number
  currency: string
  taxId: string
  notes: string
}

export function SupplierForm({ id, initial }: { id: string | null; initial: SupplierValues }) {
  const router = useRouter()
  const { pending, submit, errors, formError, ok } = useModuleAction<PurchasingResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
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
          addressBook: s("addressBook"),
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
        <Input label="Name" name="name" defaultValue={initial.name} maxLength={120} />
        <Input label="Email" name="email" type="email" defaultValue={initial.email} />
        <Input label="Phone" name="phone" defaultValue={initial.phone} maxLength={40} />
        <Input label="Tax ID" name="taxId" defaultValue={initial.taxId} maxLength={60} />
        <AddressEditor
          label="Addresses"
          initial={initial.addressBook}
          legacy={initial.address}
          multiple
          error={errors.addressBook ?? errors.address}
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
        />
        <Input
          label="Delivers in (days)"
          name="leadTimeDays"
          type="number"
          min={0}
          max={365}
          defaultValue={initial.leadTimeDays}
        />
        <Choice label="Currency" name="currency" defaultValue={initial.currency}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
      </div>
      <Input label="Notes" name="notes" defaultValue={initial.notes} maxLength={2000} />
      <ErrorText>{formError}</ErrorText>
      <FormActions>
        <SubmitButton>{id ? "Save" : "Add supplier"}</SubmitButton>
        {!id && <EditorCancel href="/purchasing/suppliers" />}
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </FormActions>
    </ActionForm>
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
  const { pending, submit, errors, formError } = useModuleAction<PurchasingResult>()
  const del = useModuleAction<PurchasingResult>()
  return (
    <div className="grid gap-4">
      {prices.length === 0 ? (
        <EmptyState
          compact
          className="px-0"
          title="No prices yet."
          description="Requests and orders use them to fill in costs."
        />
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
                  <ConfirmButton
                    confirmation={{
                      title: "Remove this supplier price?",
                      confirmLabel: "Remove price",
                      tone: "danger",
                    }}
                    variant="quiet"
                    size="icon"
                    aria-label={`Remove ${p.name}`}
                    disabled={del.pending}
                    onConfirm={() => del.submit(() => deleteSupplierPriceAction(p.id))}
                  >
                    <Trash2 />
                  </ConfirmButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <ActionForm
          pending={pending}
          errors={errors}
          noValidate
          className="grid min-w-0 gap-3"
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
          <Choice label="Product" name="productId" defaultValue="">
            <option value="">Choose…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku})
              </option>
            ))}
          </Choice>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Unit cost" name="unitCost" inputMode="decimal" />
            <Choice label="Currency" name="currency" defaultValue={currency}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Choice>
            <Input label="Min qty" name="minQty" inputMode="decimal" />
          </div>
          <FormActions>
            <SubmitButton pendingLabel="Saving…">Save price</SubmitButton>
          </FormActions>
        </ActionForm>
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
  const { pending, submit, formError } = useModuleAction<PurchasingResult>()
  return (
    <div className="grid gap-1 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-4"
          checked={isSupplier}
          disabled={pending}
          onChange={async (e) => {
            const next = e.target.checked
            if (
              await confirm({
                title: next
                  ? "Add this customer as a supplier?"
                  : "Remove this customer’s supplier role?",
                confirmLabel: next ? "Add supplier" : "Remove role",
                tone: next ? "default" : "danger",
              })
            )
              submit(() => setSupplierRoleAction(customerId, next))
          }}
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
    <div className="grid min-w-0 gap-4 border-y py-5">
      {lines.map((l, i) => {
        const p = byId.get(l.productId)
        return (
          <div
            key={l.key}
            role="group"
            aria-label={`Item ${i + 1}`}
            className={cn(
              "grid min-w-0 grid-cols-[minmax(0,1fr)_2.25rem] items-start gap-3 not-first:border-t not-first:pt-4",
              "@min-[30rem]:grid-cols-[1fr_1fr_2.25rem]",
              suppliers
                ? "@min-[52rem]:grid-cols-[1.2fr_1.2fr_6rem_7.5rem_1fr_2.25rem]"
                : "@min-[52rem]:grid-cols-[1fr_1fr_6rem_8rem_2.25rem]",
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
              <option value="">Non-stock item</option>
              {products.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.sku})
                </option>
              ))}
            </Choice>
            <Input
              label="Description"
              className="@max-[30rem]:col-span-full"
              value={l.description}
              placeholder={p?.name ?? "Describe the item"}
              maxLength={300}
              onChange={(e) => update(l.key, { description: e.target.value })}
              error={errors[`lines.${i}.description`]}
            />
            <div
              className={cn(
                "grid min-w-0 grid-cols-2 items-start gap-3 @min-[52rem]:contents",
                suppliers ? "@max-[30rem]:col-span-full" : "col-span-full",
              )}
            >
              <Input
                className="[&>label]:truncate [&>input]:tabular-nums"
                label={`Qty${p ? ` (${p.unit})` : ""}`}
                value={l.quantity}
                inputMode="decimal"
                onChange={(e) => update(l.key, { quantity: e.target.value })}
                error={errors[`lines.${i}.quantity`]}
              />
              <Input
                label={costLabel}
                className="[&>input]:tabular-nums"
                placeholder="0.00"
                value={l.cost}
                inputMode="decimal"
                onChange={(e) => update(l.key, { cost: e.target.value })}
                error={errors[`lines.${i}.estUnitCost`] ?? errors[`lines.${i}.unitCost`]}
              />
            </div>
            {suppliers && (
              <Choice
                label="Supplier"
                className="col-span-full @min-[30rem]:col-span-2 @min-[52rem]:col-span-1"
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
              className="col-start-[-2] row-start-1 mt-6.5 text-muted-foreground enabled:hover:text-danger"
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
  const { pending, submit, errors, formError, ok } = useModuleAction<PurchasingResult>()
  const [currency, setCurrency] = useState(initial.currency)
  const [lines, setLines] = useState(() =>
    draftLines(
      initial.lines,
      (l) => l.estUnitCostCents,
      (l) => l.supplierId,
    ),
  )
  const send = async (form: HTMLFormElement, andSubmit: boolean) => {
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
    if (
      andSubmit &&
      !(await confirmForm(form, {
        title: "Submit this purchase request?",
        description: "This request will leave draft status.",
        confirmLabel: "Submit request",
      }))
    )
      return
    submit(() => (id ? updateRequestAction(id, input) : createRequestAction(input, andSubmit)))
  }
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        send(e.currentTarget, submitter?.value === "submit")
      }}
    >
      <div
        className={cn(
          "grid min-w-0 items-start gap-4 @min-[18rem]:grid-cols-[minmax(0,1fr)_7rem]",
          departments.length
            ? "@min-[28rem]:grid-cols-2 @min-[45rem]:grid-cols-[1.5fr_1fr_11.5rem_7.5rem]"
            : "@min-[35rem]:grid-cols-[1fr_11.5rem_8rem]",
        )}
      >
        <Input
          label="Request title"
          name="title"
          placeholder="e.g. Office supplies"
          defaultValue={initial.title}
          maxLength={200}
          className={
            departments.length ? "@max-[28rem]:col-span-full" : "@max-[35rem]:col-span-full"
          }
        />
        {departments.length > 0 && (
          <Choice
            label="Department"
            name="departmentId"
            defaultValue={initial.departmentId}
            className="@max-[28rem]:col-span-full"
          >
            <option value="">None</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Choice>
        )}
        <Input label="Needed by" name="neededBy" type="date" defaultValue={initial.neededBy} />
        <Choice
          label="Currency"
          value={currency}
          error={errors.currency}
          onChange={(e) => setCurrency(e.target.value)}
        >
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
        <Textarea
          label="Reason (optional)"
          name="reason"
          placeholder="Why is this purchase needed?"
          rows={2}
          defaultValue={initial.reason}
          maxLength={2000}
          className="col-span-full"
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
      <div className="grid grid-cols-2 items-center gap-2 @min-[25rem]:flex @min-[25rem]:flex-wrap">
        {id ? (
          <SubmitButton>Save</SubmitButton>
        ) : (
          <>
            <SubmitButton
              className="col-span-full"
              pendingLabel="Sending…"
              name="action"
              value="submit"
            >
              Send for approval
            </SubmitButton>
            <SubmitButton
              className="px-2 @min-[25rem]:px-4"
              name="action"
              value="draft"
              variant="ghost"
            >
              Save as draft
            </SubmitButton>
            <EditorCancel href="/purchasing/requests" />
          </>
        )}
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </ActionForm>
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
  const { pending, submit, formError } = useModuleAction<PurchasingResult>()
  if (!canEdit) return null
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap gap-2">
        {status === "draft" && (
          <ConfirmButton
            confirmation={{
              title: "Submit this purchase request?",
              description: "This request will leave draft status.",
              confirmLabel: "Submit request",
            }}
            disabled={pending}
            onConfirm={() => submit(() => submitRequestAction(id))}
          >
            Send for approval
          </ConfirmButton>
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
  const { pending, submit, errors, formError } = useModuleAction<PurchasingResult>()
  const [prices, setPrices] = useState<Record<string, string>>({})
  const total = lines.reduce(
    (n, l) => n + lineTotal(l.quantityMilli, Math.round(Number(prices[l.id] || 0) * 100)),
    0,
  )
  return (
    <ActionForm
      pending={pending}
      errors={errors}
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
        <Choice label="Supplier" name="supplierId" defaultValue="" className="sm:col-span-2">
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
        <SubmitButton variant="ghost">Add quote</SubmitButton>
        <span className="text-sm">
          Quote total{" "}
          <span className="font-semibold tabular-nums">{formatMoney(total, currency)}</span>
        </span>
      </div>
      <ErrorText>{formError}</ErrorText>
    </ActionForm>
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
  const { pending, submit, formError } = useModuleAction<PurchasingResult>()
  if (!canEdit) return null
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {!chosen && (
        <ConfirmButton
          confirmation={{
            title: "Choose this supplier quote?",
            description: "This selection will be used for the purchase order.",
            confirmLabel: "Choose quote",
          }}
          size="sm"
          disabled={pending}
          onConfirm={() => submit(() => chooseQuoteAction(quoteId))}
        >
          Choose
        </ConfirmButton>
      )}
      <ConfirmButton
        confirmation={{
          title: "Delete this supplier quote?",
          tone: "danger",
          confirmLabel: "Delete quote",
        }}
        variant="quiet"
        size="sm"
        disabled={pending}
        onConfirm={() => submit(() => deleteQuoteAction(quoteId))}
      >
        Remove
      </ConfirmButton>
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
  const { pending, submit, formError } = useModuleAction<PurchasingResult>()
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
        <ConfirmButton
          confirmation={{
            title: "Create purchase orders?",
            description: "Orders will be created from the selected supplier quotes.",
            confirmLabel: "Create orders",
          }}
          disabled={pending}
          onConfirm={() =>
            submit(
              () => ordersFromRequestAction(requestId, loc),
              (r) => {
                if (r.ids?.length === 1) router.push(`/purchasing/orders/${r.ids[0]}`)
              },
            )
          }
        >
          Create purchase orders
        </ConfirmButton>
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
  const { pending, submit, errors, formError, ok } = useModuleAction<PurchasingResult>()
  const [currency, setCurrency] = useState(initial.currency)
  const [supplierId, setSupplierId] = useState(initial.supplierId)
  const [lines, setLines] = useState(() => draftLines(initial.lines, (l) => l.unitCostCents))
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-5"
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
      <div className="grid min-w-0 items-start gap-4 @min-[26rem]:grid-cols-2 @min-[48rem]:grid-cols-4">
        <Choice
          label="Supplier"
          value={supplierId}
          disabled={supplierLocked}
          error={errors.supplierId}
          className="@min-[26rem]:col-span-2"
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
        <Choice label="Receive into" name="locationId" defaultValue={initial.locationId}>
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
        <Input label="Order date" name="orderDate" type="date" defaultValue={initial.orderDate} />
        <Input label="Expected" name="expectedOn" type="date" defaultValue={initial.expectedOn} />
        <Input
          label="Notes for the supplier"
          name="notes"
          defaultValue={initial.notes}
          maxLength={2000}
          className="@min-[26rem]:col-span-2"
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
      <FormActions>
        <SubmitButton>{id ? "Save" : "Create order"}</SubmitButton>
        {!id && <EditorCancel href="/purchasing/orders" />}
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </FormActions>
    </ActionForm>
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
  const { pending, submit, formError } = useModuleAction<PurchasingResult>()
  if (!canOrder) return null
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "draft" && (
          <ConfirmButton
            confirmation={{
              title: "Submit this purchase order?",
              description: "The order will leave draft status.",
              confirmLabel: "Submit order",
            }}
            disabled={pending}
            onConfirm={() => submit(() => submitOrderAction(id))}
          >
            Submit for approval
          </ConfirmButton>
        )}
        {status === "approved" && (
          <ConfirmButton
            confirmation={{
              title: "Mark this purchase order as sent?",
              description: "This records that you already sent it to the supplier.",
              confirmLabel: "Mark sent",
            }}
            disabled={pending}
            onConfirm={() => submit(() => markOrderSentAction(id))}
          >
            Mark as sent
          </ConfirmButton>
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
  receivedOn,
  lines,
  locations,
  defaultLocationId,
  qc,
  partial,
}: {
  orderId: string
  receivedOn: string
  lines: ReceivableLine[]
  locations: Option[]
  defaultLocationId: string | null
  qc: boolean
  partial: boolean
}) {
  const { pending, submit, errors, formError } = useModuleAction<PurchasingResult>()
  // One key per form: a double click or a retry records one delivery.
  const [key] = useState(() => crypto.randomUUID())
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
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        const destination = locations.find((l) => l.id === s("locationId"))?.name
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Record this delivery?",
            description: `Record ${s("deliveryNote").trim() || "this delivery"}${destination ? ` at ${destination}` : ""} on ${s("receivedOn")}. Only accepted products go into stock.`,
            confirmLabel: "Receive goods",
          }))
        )
          return
        submit(
          () =>
            receiveGoodsAction(orderId, {
              locationId: s("locationId"),
              receivedOn: s("receivedOn"),
              deliveryNote: s("deliveryNote"),
              idempotencyKey: key,
              lines: due.map((l) => ({
                lineId: l.id,
                expectedAcceptedMilli: l.acceptedMilli,
                expectedRejectedMilli: l.rejectedMilli,
                accepted: values[l.id]?.accepted || "0",
                rejected: values[l.id]?.rejected || "0",
                rejectReason: values[l.id]?.reason ?? "",
              })),
            }),
          () => toast.success("Delivery recorded."),
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Choice label="Into" name="locationId" defaultValue={defaultLocationId ?? ""}>
          <option value="">Choose…</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <Input label="Received on" name="receivedOn" type="date" defaultValue={receivedOn} />
        <Input label="Delivery note no." name="deliveryNote" maxLength={80} />
      </div>
      <div className="grid gap-2">
        {due.map((l, i) => {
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
      <FormActions>
        <SubmitButton pendingLabel="Recording…">Record delivery</SubmitButton>
      </FormActions>
    </ActionForm>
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
  const { pending, submit, errors, formError } = useModuleAction<PurchasingResult>()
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
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Return goods to the supplier?",
            description: "Items returned from stock will reduce the quantity on hand.",
            confirmLabel: "Record return",
            tone: "danger",
          }))
        )
          return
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
        <Input label="Why" name="reason" maxLength={500} />
        <Choice label="Stock leaves from" name="locationId" defaultValue={defaultLocationId ?? ""}>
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
        <SubmitButton pendingLabel="Sending…">Send back</SubmitButton>
        <CancelButton variant="ghost" onClick={() => setOpen(false)} />
      </div>
    </ActionForm>
  )
}
