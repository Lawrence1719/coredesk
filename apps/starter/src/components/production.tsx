"use client"

import {
  formatQuantity,
  STATUS_LABELS,
  type WorkOrderStatus,
} from "@templates/production/definitions"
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
  archiveBomAction,
  cancelWorkOrderAction,
  closeWorkOrderAction,
  completeWorkOrderAction,
  createWorkOrderAction,
  deleteWorkOrderAction,
  issueMaterialsAction,
  type ProductionResult,
  planSubassembliesAction,
  releaseWorkOrderAction,
  requestShortagesAction,
  saveBomAction,
  updateWorkOrderAction,
} from "@/app/actions/production"
import { Choice, Input } from "./fields"

type Option = { id: string; name: string }
type ProductOption = { id: string; name: string; sku: string; unit: string }

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [result, setResult] = useState<ProductionResult | null>(null)
  const submit = (
    fn: () => Promise<ProductionResult>,
    onOk?: (r: ProductionResult & { ok: true }) => void,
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
  const message = result?.ok ? (result.message ?? null) : null
  return { pending, submit, errors, formError, ok: !!result?.ok, message }
}

const TONE: Record<WorkOrderStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  released: "bg-primary/10 text-primary",
  in_progress: "bg-warning/15 text-warning-foreground",
  completed: "bg-success/15 text-success",
  cancelled: "bg-muted text-muted-foreground",
}

export function WorkOrderStatusBadge({ status }: { status: WorkOrderStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}

const TABS = [
  { href: "/production", label: "Overview" },
  { href: "/production/work-orders", label: "Work orders" },
  { href: "/production/recipes", label: "Recipes" },
  { href: "/production/planning", label: "Planning" },
]

export function ProductionTabs() {
  const path = usePathname()
  return (
    <nav aria-label="Production" className="flex gap-1 overflow-x-auto border-b text-sm">
      {TABS.map((t) => {
        const active = t.href === "/production" ? path === t.href : path.startsWith(t.href)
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

// ---------- Recipes ----------

type ComponentDraft = { key: string; componentId: string; quantity: string; scrapPercent: string }
type OperationDraft = { key: string; name: string; minutes: string; labourRate: string }
const newKey = () => Math.random().toString(36).slice(2)

export function RecipeEditor({
  productId,
  unit,
  materials,
  initial,
}: {
  productId: string
  unit: string
  materials: ProductOption[]
  initial: {
    outputQty: string
    notes: string
    components: { componentId: string; quantity: string; scrapPercent: string }[]
    operations: { name: string; minutes: string; labourRate: string }[]
  }
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  const [components, setComponents] = useState<ComponentDraft[]>(() =>
    (initial.components.length
      ? initial.components
      : [{ componentId: "", quantity: "1", scrapPercent: "0" }]
    ).map((c) => ({
      ...c,
      key: newKey(),
    })),
  )
  const [operations, setOperations] = useState<OperationDraft[]>(() =>
    initial.operations.map((o) => ({ ...o, key: newKey() })),
  )
  const byId = new Map(materials.map((m) => [m.id, m]))
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        submit(() =>
          saveBomAction(productId, {
            outputQty: String(f.get("outputQty") ?? ""),
            notes: String(f.get("notes") ?? ""),
            components: components.map(({ key: _k, ...c }) => c),
            operations: operations.map(({ key: _k, ...o }) => o),
          }),
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <Input
          label={`One batch makes (${unit})`}
          name="outputQty"
          inputMode="decimal"
          defaultValue={initial.outputQty}
          error={errors.outputQty}
        />
        <Input label="Notes" name="notes" defaultValue={initial.notes} maxLength={2000} />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Materials per batch</legend>
        {components.map((c, i) => (
          <div
            key={c.key}
            className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_8rem_6rem_auto]"
          >
            <Choice
              label="Material"
              value={c.componentId}
              error={errors[`components.${i}.componentId`]}
              onChange={(e) =>
                setComponents((all) =>
                  all.map((x) => (x.key === c.key ? { ...x, componentId: e.target.value } : x)),
                )
              }
            >
              <option value="">Choose…</option>
              {materials
                .filter((m) => m.id !== productId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.sku})
                  </option>
                ))}
            </Choice>
            <Input
              label={`Qty${byId.get(c.componentId) ? ` (${byId.get(c.componentId)?.unit})` : ""}`}
              value={c.quantity}
              inputMode="decimal"
              error={errors[`components.${i}.quantity`]}
              onChange={(e) =>
                setComponents((all) =>
                  all.map((x) => (x.key === c.key ? { ...x, quantity: e.target.value } : x)),
                )
              }
            />
            <Input
              label="Scrap %"
              value={c.scrapPercent}
              inputMode="numeric"
              error={errors[`components.${i}.scrapPercent`]}
              onChange={(e) =>
                setComponents((all) =>
                  all.map((x) => (x.key === c.key ? { ...x, scrapPercent: e.target.value } : x)),
                )
              }
            />
            <Button
              type="button"
              variant="quiet"
              size="icon"
              aria-label={`Remove material ${i + 1}`}
              disabled={components.length === 1}
              onClick={() => setComponents((all) => all.filter((x) => x.key !== c.key))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <ErrorText>{errors.components ?? null}</ErrorText>
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setComponents((all) => [
                ...all,
                { key: newKey(), componentId: "", quantity: "1", scrapPercent: "0" },
              ])
            }
          >
            <Plus /> Add a material
          </Button>
        </div>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Work per batch (optional)</legend>
        {operations.map((o, i) => (
          <div
            key={o.key}
            className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_7rem_8rem_auto]"
          >
            <Input
              label="Step"
              value={o.name}
              maxLength={120}
              error={errors[`operations.${i}.name`]}
              onChange={(e) =>
                setOperations((all) =>
                  all.map((x) => (x.key === o.key ? { ...x, name: e.target.value } : x)),
                )
              }
            />
            <Input
              label="Minutes"
              value={o.minutes}
              inputMode="numeric"
              error={errors[`operations.${i}.minutes`]}
              onChange={(e) =>
                setOperations((all) =>
                  all.map((x) => (x.key === o.key ? { ...x, minutes: e.target.value } : x)),
                )
              }
            />
            <Input
              label="Labour per hour"
              value={o.labourRate}
              inputMode="decimal"
              error={errors[`operations.${i}.labourRate`]}
              onChange={(e) =>
                setOperations((all) =>
                  all.map((x) => (x.key === o.key ? { ...x, labourRate: e.target.value } : x)),
                )
              }
            />
            <Button
              type="button"
              variant="quiet"
              size="icon"
              aria-label={`Remove step ${i + 1}`}
              onClick={() => setOperations((all) => all.filter((x) => x.key !== o.key))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setOperations((all) => [
                ...all,
                { key: newKey(), name: "", minutes: "0", labourRate: "" },
              ])
            }
          >
            <Plus /> Add a step
          </Button>
        </div>
      </fieldset>
      <ErrorText>
        {Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      </ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>Save as a new version</Button>
        {ok && <span className="text-sm text-success">Saved</span>}
      </div>
    </form>
  )
}

export function ArchiveRecipe({ productId }: { productId: string }) {
  const { pending, submit, formError } = useAction()
  return (
    <>
      <Button
        variant="ghost"
        disabled={pending}
        onClick={async () => {
          if (
            await confirm({
              title: "Stop using this recipe?",
              description: "Work orders already made keep theirs.",
              tone: "danger",
              confirmLabel: "Stop using it",
            })
          )
            submit(() => archiveBomAction(productId))
        }}
      >
        Stop using
      </Button>
      {formError && <span className="text-xs text-danger">{formError}</span>}
    </>
  )
}

// ---------- Work orders ----------

export function WorkOrderForm({
  id,
  products,
  locations,
  initial,
}: {
  id: string | null
  products: ProductOption[]
  locations: Option[]
  initial: { productId: string; quantity: string; locationId: string; dueOn: string; notes: string }
}) {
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
          productId: id ? initial.productId : s("productId"),
          quantity: s("quantity"),
          locationId: s("locationId"),
          dueOn: s("dueOn"),
          notes: s("notes"),
        }
        submit(() => (id ? updateWorkOrderAction(id, input) : createWorkOrderAction(input)))
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Choice
          label="Make"
          name="productId"
          defaultValue={initial.productId}
          disabled={!!id}
          error={errors.productId}
          className="sm:col-span-2"
        >
          <option value="">Choose a product with a recipe…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.sku})
            </option>
          ))}
        </Choice>
        <Input
          label="Quantity"
          name="quantity"
          inputMode="decimal"
          defaultValue={initial.quantity}
          error={errors.quantity}
        />
        <Input
          label="Due"
          name="dueOn"
          type="date"
          defaultValue={initial.dueOn}
          error={errors.dueOn}
        />
        <Choice
          label="Made at"
          name="locationId"
          defaultValue={initial.locationId}
          error={errors.locationId}
          className="sm:col-span-2"
        >
          <option value="">Choose…</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Choice>
        <Input
          label="Notes"
          name="notes"
          defaultValue={initial.notes}
          maxLength={2000}
          className="sm:col-span-2"
        />
      </div>
      <ErrorText>{Object.keys(errors).length ? null : formError}</ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{id ? "Save" : "Create work order"}</Button>
        {ok && id && <span className="text-sm text-success">Saved</span>}
      </div>
    </form>
  )
}

export function WorkOrderActions({
  id,
  status,
  canWrite,
  nothingUsed,
}: {
  id: string
  status: WorkOrderStatus
  canWrite: boolean
  nothingUsed: boolean
}) {
  const { pending, submit, formError, message } = useAction()
  if (!canWrite) return null
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "draft" && (
          <Button disabled={pending} onClick={() => submit(() => releaseWorkOrderAction(id))}>
            Release to make
          </Button>
        )}
        {status === "in_progress" && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm({
                  title: "Finish early?",
                  description: "Nothing more will be made on this work order.",
                  tone: "danger",
                  confirmLabel: "Finish early",
                })
              )
                submit(() => closeWorkOrderAction(id))
            }}
          >
            Finish early
          </Button>
        )}
        {(status === "draft" || status === "released") && nothingUsed && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Why are you cancelling this work order?",
                label: "Reason",
                tone: "danger",
                confirmLabel: "Yes, cancel",
                cancelLabel: "Keep it",
              })
              if (reason) submit(() => cancelWorkOrderAction(id, reason))
            }}
          >
            Cancel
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
                submit(() => deleteWorkOrderAction(id))
            }}
          >
            Delete
          </Button>
        )}
      </div>
      {message && <span className="text-xs text-success">{message}</span>}
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

export function IssueForm({
  id,
  materials,
}: {
  id: string
  materials: {
    id: string
    name: string
    unit: string
    remainingMilli: number
    onHandMilli: number
  }[]
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      materials.map((m) => [
        m.id,
        String(Math.min(m.remainingMilli, Math.max(0, m.onHandMilli)) / 1000),
      ]),
    ),
  )
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        submit(() =>
          issueMaterialsAction(id, {
            items: materials.map((m) => ({ materialId: m.id, quantity: values[m.id] || "0" })),
          }),
        )
      }}
    >
      {materials.map((m, i) => (
        <div key={m.id} className="grid grid-cols-[1fr_8rem] items-end gap-2">
          <p className="pb-2 text-sm">
            {m.name}{" "}
            <span className="text-muted-foreground">
              · {formatQuantity(m.remainingMilli, m.unit)} still needed ·{" "}
              {formatQuantity(m.onHandMilli, m.unit)} here
            </span>
          </p>
          <Input
            label="Take"
            value={values[m.id] ?? ""}
            inputMode="decimal"
            error={errors[`items.${i}.quantity`]}
            onChange={(e) => setValues((v) => ({ ...v, [m.id]: e.target.value }))}
          />
        </div>
      ))}
      <ErrorText>{errors.quantity ?? errors.items ?? formError}</ErrorText>
      <div className="flex items-center gap-3">
        <Button variant="ghost" disabled={pending}>
          Take from stock
        </Button>
        {ok && <span className="text-sm text-success">Taken from stock</span>}
      </div>
    </form>
  )
}

export function CompleteForm({
  id,
  unit,
  remainingMilli,
  standardMinutes,
  backflush,
}: {
  id: string
  unit: string
  remainingMilli: number
  standardMinutes: number
  backflush: boolean
}) {
  const { pending, submit, errors, formError, ok } = useAction()
  const [key, setKey] = useState(() => crypto.randomUUID())
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? "")
        submit(
          () =>
            completeWorkOrderAction(id, {
              quantity: s("quantity"),
              scrap: s("scrap") || "0",
              labourMinutes: s("labourMinutes"),
              idempotencyKey: key,
            }),
          () => setKey(crypto.randomUUID()),
        )
      }}
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          label={`Good units made (${unit})`}
          name="quantity"
          inputMode="decimal"
          defaultValue={String(remainingMilli / 1000)}
          error={errors.quantity}
        />
        <Input
          label="Scrapped"
          name="scrap"
          inputMode="decimal"
          defaultValue="0"
          error={errors.scrap}
        />
        <Input
          label="Labour minutes"
          name="labourMinutes"
          inputMode="numeric"
          placeholder={standardMinutes ? `Recipe: ${standardMinutes} for all` : "From the recipe"}
          error={errors.labourMinutes}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {backflush
          ? "The materials for this output are taken from stock now."
          : "Uses the materials already taken from stock."}{" "}
        Good units go into stock at what they cost.
      </p>
      <ErrorText>{Object.keys(errors).length ? null : formError}</ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Recording…" : "Report output"}</Button>
        {ok && <span className="text-sm text-success">Recorded and put into stock</span>}
      </div>
    </form>
  )
}

export function PlanningActions({
  canRequest,
  hasBought,
  hasMade,
}: {
  canRequest: boolean
  hasBought: boolean
  hasMade: boolean
}) {
  const router = useRouter()
  const req = useAction()
  const sub = useAction()
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {canRequest && hasBought && (
          <Button
            disabled={req.pending}
            onClick={() =>
              req.submit(
                () => requestShortagesAction(),
                (r) => {
                  if (r.id) router.push(`/purchasing/requests/${r.id}`)
                },
              )
            }
          >
            Ask Purchasing for what&apos;s short
          </Button>
        )}
        {hasMade && (
          <Button
            variant="ghost"
            disabled={sub.pending}
            onClick={() => sub.submit(() => planSubassembliesAction())}
          >
            Plan work orders for made parts
          </Button>
        )}
      </div>
      {req.message && <p className="text-sm text-muted-foreground">{req.message}</p>}
      {sub.ok && <p className="text-sm text-success">Draft work orders created.</p>}
      <ErrorText>{req.formError ?? sub.formError}</ErrorText>
    </div>
  )
}
