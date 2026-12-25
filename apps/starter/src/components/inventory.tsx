"use client"
import type { Address } from "@templates/db/address"
import {
  CURRENCIES,
  formatQuantity,
  ISSUE_REASONS,
  type IssueInput,
  type ProductInput,
  REASON_LABELS,
  REPLENISHMENT,
  REPLENISHMENT_LABELS,
  type ReceiveInput,
  type TransferInput,
} from "@templates/inventory/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ConfirmButton, type ConfirmOptions, confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  FormActions,
  FormFooter,
  Input,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { Dialog, DialogClose, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { EmptyState } from "@templates/ui/states"
import { notifyAction, toast } from "@templates/ui/toast"
import { Plus, Trash2, Warehouse } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import {
  countAction,
  deleteProductAction,
  type InventoryResult,
  issueAction,
  receiveAction,
  saveLocationAction,
  saveProductAction,
  setLocationStatusAction,
  setProductStatusAction,
  transferAction,
} from "@/app/actions/inventory"
import type { FieldData } from "@/lib/custom-fields"
import { AddressEditor } from "./address-fields"
import { CustomFields, collectFields } from "./custom-fields"
import { EditorCancel } from "./editor-cancel"
import {
  checkProductFiles,
  ProductFiles,
  type ProductMedia,
  type ProductUpload,
  uploadProductFiles,
} from "./product-files"
import { useCreationHost } from "./quick-create-context"
import { useModuleAction } from "./use-module-action"

const values = <T,>(form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as unknown as T

// ---------- Product ----------

export type ProductFormValues = Record<
  keyof ProductInput | "description" | "category" | "barcode",
  string
>

export function ProductForm({
  id,
  custom,
  initial,
  categories,
  media,
  suppliers,
}: {
  id: string | null
  custom: FieldData
  initial: ProductFormValues
  categories: string[]
  media?: ProductMedia
  /** Contacts marked as suppliers; omit when purchasing is off. */
  suppliers?: { id: string; name: string }[]
}) {
  const router = useRouter()
  const { pending, submit, errors, formError, reset } = useModuleAction<InventoryResult>()
  const quick = useCreationHost(pending)
  const [files, setFiles] = useState<ProductUpload[]>([])
  const requestId = useRef<string | null>(null)
  const [savedId, setSavedId] = useState<string>()
  const finish = (productId: string) => {
    if (quick) quick.created(productId)
    else router.push(`/inventory/${productId}`)
  }
  async function attach(productId: string): Promise<InventoryResult> {
    const failed = await uploadProductFiles(productId, files)
    if (!failed.length) return { ok: true, id: productId }
    setFiles(failed)
    setSavedId(productId)
    return { ok: false, error: "Product saved. These files didn’t upload." }
  }

  // Retry only failed files against the saved record. Never resubmit the product.
  if (savedId) {
    return (
      <ActionForm
        pending={pending}
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit(
            () => attach(savedId),
            () => finish(savedId),
          )
        }}
      >
        <ErrorText>{formError}</ErrorText>
        <ul className="grid gap-2 text-sm [overflow-wrap:anywhere]">
          {files.map(({ file, error }, i) => (
            <li key={i}>
              <strong>{file.name}</strong> — {error}
            </li>
          ))}
        </ul>
        <FormActions>
          <SubmitButton pendingLabel="Uploading…">Retry uploads</SubmitButton>
          <CancelButton
            onClick={() => {
              finish(savedId)
              router.refresh()
            }}
          >
            Finish without these files
          </CancelButton>
        </FormActions>
      </ActionForm>
    )
  }

  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container flex min-w-0 flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const input = values<ProductInput>(e.currentTarget)
        const fields = collectFields(custom, new FormData(e.currentTarget))
        submit(
          async () => {
            if (media && files.length) {
              const error = await checkProductFiles(files, media.maxBytes)
              if (error) return { ok: false, error }
            }
            const result = await saveProductAction(
              id,
              input,
              custom.orgId,
              fields,
              id ? undefined : (requestId.current ??= crypto.randomUUID()),
            )
            if (!id && result.ok && result.sku) toast.success("Product saved · " + result.sku)
            return result.ok && result.id && files.length ? attach(result.id) : result
          },
          (r) => {
            if (r.id) finish(r.id)
          },
        )
      }}
    >
      <section className="grid min-w-0 gap-4 @[30rem]:grid-cols-2 @[48rem]:grid-cols-4">
        <h2 className="col-span-full font-semibold">Product details</h2>
        <Input
          label="Name"
          placeholder="e.g. Coffee beans"
          name="name"
          defaultValue={initial.name}
          maxLength={120}
          autoComplete="off"
          autoFocus={!!quick}
        />
        <Input
          label="SKU"
          placeholder={id ? "Enter SKU" : "Automatic on save"}
          name="sku"
          defaultValue={initial.sku}
          maxLength={40}
          hint={
            id
              ? "Keep this code unless correcting a label."
              : "Leave blank or enter an existing SKU."
          }
        />
        <Choice
          placeholder="Choose or type"
          editable
          label="Category"
          name="category"
          defaultValue={initial.category}
          maxLength={60}
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Choice>
        <Input
          label="Barcode"
          placeholder="Scan or enter barcode"
          name="barcode"
          defaultValue={initial.barcode}
          maxLength={64}
        />
      </section>
      <section className="grid min-w-0 gap-4 border-t pt-5 @[30rem]:grid-cols-2 @[48rem]:grid-cols-4">
        <h2 className="col-span-full font-semibold">Pricing</h2>
        <Input
          label="Unit"
          placeholder="e.g. kg"
          name="unit"
          defaultValue={initial.unit}
          maxLength={12}
          hint="pcs, kg, box, L…"
        />
        <Choice label="Currency" name="currency" defaultValue={initial.currency}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
        <Input label="Cost per unit" name="cost" inputMode="decimal" defaultValue={initial.cost} />
        <Input
          label="Selling price"
          name="price"
          inputMode="decimal"
          defaultValue={initial.price}
        />
      </section>
      <section className="grid min-w-0 gap-4 border-t pt-5 @[30rem]:grid-cols-2 @[48rem]:grid-cols-4">
        <h2 className="col-span-full font-semibold">Stock and replenishment</h2>
        <Input
          label="Reorder point"
          placeholder="0"
          name="reorderPoint"
          inputMode="decimal"
          defaultValue={initial.reorderPoint}
          hint="Alert when total stock falls to this. 0 for no alert."
        />
        <Input
          label="Reorder quantity"
          placeholder="10"
          name="reorderQty"
          inputMode="decimal"
          defaultValue={initial.reorderQty}
          hint="How much you usually order."
        />
        <Choice
          label="How it's replenished"
          name="replenishment"
          defaultValue={initial.replenishment || "buy"}
        >
          {REPLENISHMENT.map((r) => (
            <option key={r} value={r}>
              {REPLENISHMENT_LABELS[r]}
            </option>
          ))}
        </Choice>
        {suppliers && (
          <Choice
            label="Usually bought from"
            name="preferredSupplierId"
            defaultValue={initial.preferredSupplierId}
          >
            <option value="">No preferred supplier</option>
            {suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Choice>
        )}
      </section>
      <Textarea
        label="Description"
        placeholder="Product details, size or variant"
        name="description"
        rows={3}
        maxLength={2000}
        defaultValue={initial.description}
      />
      <CustomFields data={custom} />
      {media && (
        <ProductFiles
          media={media}
          files={files}
          onChange={(next) => {
            if (formError) reset()
            setFiles(next)
          }}
          pending={pending}
        />
      )}
      <FormFooter
        error={Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      >
        <EditorCancel href={id ? `/inventory/${id}` : "/inventory"} />
        <SubmitButton>{id ? "Save changes" : "Add product"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function ProductStatusActions({
  id,
  sku,
  archived,
  canDelete,
}: {
  id: string
  sku: string
  archived: boolean
  canDelete: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const act = async (
    fn: () => Promise<InventoryResult | undefined>,
    confirmText: ConfirmOptions,
    success?: string,
  ) => {
    if (!(await confirm(confirmText))) return
    start(async () => {
      await notifyAction(fn, success)
      router.refresh()
    })
  }
  return (
    <>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() =>
          act(
            () => setProductStatusAction(id, !archived),
            {
              title: `${archived ? "Restore" : "Archive"} ${sku}?`,
              confirmLabel: archived ? "Restore" : "Archive",
              tone: archived ? "default" : "danger",
            },
            archived ? `${sku} restored` : `${sku} archived`,
          )
        }
      >
        {archived ? "Restore" : "Archive"}
      </Button>
      {canDelete && (
        <Button
          variant="danger"
          disabled={pending}
          onClick={() =>
            act(() => deleteProductAction(id), {
              title: `Delete ${sku}?`,
              description: "Only products with no stock history can be deleted.",
              tone: "danger",
              confirmLabel: "Delete",
            })
          }
        >
          <Trash2 /> Delete
        </Button>
      )}
    </>
  )
}

// ---------- Moving stock ----------

type Loc = {
  movementVersion: number
  movable: boolean
  countable: boolean
  id: string
  name: string
  quantityMilli: number
  active: boolean
}
const TABS = [
  { id: "receive", label: "Receive" },
  { id: "issue", label: "Issue" },
  { id: "transfer", label: "Transfer" },
  { id: "count", label: "Count" },
] as const

/** Receive, issue, transfer and count from one card. Every action writes to the ledger. */
export function StockActions({
  productId,
  unit,
  locations,
  canCount,
  archived,
}: {
  productId: string
  unit: string
  locations: Loc[]
  canCount: boolean
  archived: boolean
}) {
  const tabs = TABS.filter(
    (t) =>
      (t.id === "count" ? canCount : locations.some((l) => l.movable)) &&
      (!archived || t.id === "issue" || t.id === "count"),
  )
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>(tabs[0]?.id ?? "issue")
  const [done, setDone] = useState<string | null>(null)
  const { pending, submit, errors, formError, reset } = useModuleAction<InventoryResult>()
  const [key, setKey] = useState(0)
  const active = locations.filter((l) => l.active && l.movable)
  const withStock = locations.filter((l) => l.quantityMilli > 0 && l.movable)
  const label = (l: Loc) => `${l.name} (${formatQuantity(l.quantityMilli, unit)})`

  if (locations.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        Add a{" "}
        <a href="/inventory/locations" className="underline">
          location
        </a>{" "}
        first.
      </p>
    )

  const ok = (msg: string) => () => {
    setDone(msg)
    setKey((k) => k + 1)
  }
  const locSelect = (name: string, labelText: string, list: Loc[], error?: string) => (
    <Choice label={labelText} name={name} error={error} defaultValue={list[0]?.id}>
      {list.map((l) => (
        <option key={l.id} value={l.id}>
          {label(l)}
        </option>
      ))}
    </Choice>
  )

  return (
    <div className="grid gap-4">
      <div role="tablist" aria-label="Stock action" className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id)
              setDone(null)
              reset()
            }}
            className={cn(
              "h-8 rounded-full border px-3 text-sm",
              tab === t.id
                ? "border-foreground bg-accent font-medium"
                : "text-muted-foreground hover:bg-accent",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <ActionForm
        pending={pending}
        errors={errors}
        key={
          tab === "count"
            ? JSON.stringify([tab, key, locations.map((l) => [l.id, l.movementVersion])])
            : `${tab}-${key}`
        }
        noValidate
        className="grid gap-3"
        onChange={() => setDone(null)}
        onSubmit={async (e) => {
          e.preventDefault()
          const v = values<Record<string, string>>(e.currentTarget)
          const locationName = (id?: string) =>
            locations.find((l) => l.id === id)?.name ?? "the selected location"
          const action = TABS.find((t) => t.id === tab)?.label ?? "Save"
          if (
            !(await confirmForm(e.currentTarget, {
              title: `${action} ${tab === "count" ? v.counted : v.quantity} ${unit}?`,
              description:
                tab === "transfer"
                  ? `From ${locationName(v.fromLocationId)} to ${locationName(v.toLocationId)}.`
                  : tab === "count"
                    ? `Counted stock at ${locationName(v.locationId)} will be adjusted after any required approval.`
                    : `This will ${tab === "receive" ? "add stock to" : "remove stock from"} ${locationName(v.locationId)}.`,
              confirmLabel: action,
              tone: "danger",
            }))
          )
            return
          if (tab === "receive")
            submit(
              () => receiveAction(productId, v as ReceiveInput),
              ok(`Received ${v.quantity} ${unit}.`),
            )
          if (tab === "issue")
            submit(
              () => issueAction(productId, v as unknown as IssueInput),
              ok(`Issued ${v.quantity} ${unit}.`),
            )
          if (tab === "transfer")
            submit(
              () => transferAction(productId, v as TransferInput),
              ok(`Moved ${v.quantity} ${unit}.`),
            )
          if (tab === "count")
            submit(
              () =>
                countAction(productId, {
                  locationId: v.locationId ?? "",
                  counted: v.counted,
                  expectedVersion: locations.find((l) => l.id === v.locationId)?.movementVersion,
                  note: v.note,
                }),
              ok("Count saved."),
            )
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {tab === "receive" && (
            <>
              {locSelect("locationId", "Into", active, errors.locationId)}
              <Input
                label={`Quantity (${unit})`}
                placeholder="1"
                name="quantity"
                inputMode="decimal"
              />
              <Input
                label="Cost per unit"
                name="unitCost"
                inputMode="decimal"
                placeholder="Optional"
              />
              <Input
                label="Reference"
                name="reference"
                placeholder="PO or delivery note"
                maxLength={100}
              />
            </>
          )}
          {tab === "issue" &&
            (withStock.length === 0 ? (
              <EmptyState
                compact
                className="sm:col-span-2 px-0"
                title="Nothing on hand to issue."
              />
            ) : (
              <>
                {locSelect("locationId", "From", withStock, errors.locationId)}
                <Input
                  label={`Quantity (${unit})`}
                  placeholder="1"
                  name="quantity"
                  inputMode="decimal"
                />
                <Choice label="Reason" name="reason" defaultValue="sold">
                  {ISSUE_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {REASON_LABELS[r]}
                    </option>
                  ))}
                </Choice>
                <Input
                  label="Reference"
                  name="reference"
                  placeholder="Order or invoice number"
                  maxLength={100}
                />
              </>
            ))}
          {tab === "transfer" &&
            (withStock.length === 0 || active.length < 2 ? (
              <EmptyState
                compact
                className="sm:col-span-2 px-0"
                title={
                  withStock.length === 0
                    ? "Nothing on hand to move."
                    : "Transfers need two active locations."
                }
              />
            ) : (
              <>
                {locSelect("fromLocationId", "From", withStock, errors.fromLocationId)}
                <Choice
                  label="To"
                  name="toLocationId"
                  defaultValue={active.find((l) => l.id !== withStock[0]?.id)?.id}
                >
                  {active.map((l) => (
                    <option key={l.id} value={l.id}>
                      {label(l)}
                    </option>
                  ))}
                </Choice>
                <Input
                  label={`Quantity (${unit})`}
                  placeholder="1"
                  name="quantity"
                  inputMode="decimal"
                />
              </>
            ))}
          {tab === "count" && (
            <>
              {locSelect(
                "locationId",
                "Location",
                locations.filter((l) => l.countable),
                errors.locationId,
              )}
              <Input
                label={`Counted (${unit})`}
                placeholder="0"
                name="counted"
                inputMode="decimal"
                hint="What's actually there. The difference is recorded."
              />
            </>
          )}
          <Input
            label="Note"
            name="note"
            maxLength={500}
            placeholder="Optional"
            className="sm:col-span-2"
          />
        </div>
        <FormActions>
          <SubmitButton>{TABS.find((t) => t.id === tab)?.label}</SubmitButton>
          {done && <span className="text-sm text-success">{done}</span>}
          <ErrorText>{formError}</ErrorText>
        </FormActions>
      </ActionForm>
    </div>
  )
}

// ---------- Locations ----------

export function LocationEditor({
  location,
}: {
  location?: {
    id: string
    name: string
    address: string | null
    addressBook?: Address[] | null
    status: string
  }
}) {
  const [open, setOpen] = useState(false)
  const { pending, submit, errors, formError, reset } = useModuleAction<InventoryResult>()
  const router = useRouter()
  const [busy, start] = useTransition()
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        reset()
        setOpen(next)
      }}
    >
      {location ? (
        <div className="flex gap-1">
          <DialogTrigger asChild>
            <Button type="button" variant="quiet" size="sm" disabled={busy}>
              Edit
            </Button>
          </DialogTrigger>
          <ConfirmButton
            confirmation={{
              title: `${location.status === "active" ? "Archive" : "Restore"} ${location.name}?`,
              confirmLabel: location.status === "active" ? "Archive" : "Restore",
              tone: location.status === "active" ? "danger" : "default",
            }}
            variant="quiet"
            size="sm"
            disabled={busy}
            onConfirm={() =>
              start(async () => {
                await notifyAction(
                  () => setLocationStatusAction(location.id, location.status === "active"),
                  location.status === "active" ? "Location archived" : "Location restored",
                )
                router.refresh()
              })
            }
          >
            {location.status === "active" ? "Archive" : "Restore"}
          </ConfirmButton>
        </div>
      ) : (
        <DialogTrigger asChild>
          <Button type="button">
            <Plus aria-hidden /> New location
          </Button>
        </DialogTrigger>
      )}
      <ModalContent
        title={location ? "Edit location" : "New location"}
        icon={<Warehouse aria-hidden />}
        className="max-w-xl"
        busy={pending}
      >
        <ActionForm
          pending={pending}
          errors={errors}
          noValidate
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            submit(
              () =>
                saveLocationAction(location?.id ?? null, {
                  name: String(f.get("name") ?? ""),
                  address: String(f.get("address") ?? ""),
                  addressBook: String(f.get("addressBook") ?? "[]"),
                }),
              () => setOpen(false),
            )
          }}
        >
          <Input
            label="Location name"
            name="name"
            defaultValue={location?.name}
            placeholder="Main warehouse"
            autoFocus
            required
            maxLength={80}
          />
          <AddressEditor
            initial={location?.addressBook}
            legacy={location?.address}
            error={errors.addressBook ?? errors.address}
          />
          <ErrorText>{formError}</ErrorText>
          <FormActions className="justify-end">
            <DialogClose asChild>
              <CancelButton />
            </DialogClose>
            <SubmitButton>{location ? "Save changes" : "Add location"}</SubmitButton>
          </FormActions>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
