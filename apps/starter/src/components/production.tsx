"use client"

import {
  formatQuantity,
  STATUS_LABELS,
  type WorkOrderStatus,
} from "@templates/production/definitions"
import { Button } from "@templates/ui/button"
import { ConfirmButton, confirm, confirmForm, prompt } from "@templates/ui/confirm"
import {
  ActionForm,
  Choice,
  ErrorText,
  FormActions,
  FormFooter,
  Input,
  SubmitButton,
} from "@templates/ui/form"
import { Plus, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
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
import { BusinessStatus } from "@/components/business-status"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type Option = { id: string; name: string }
type ProductOption = { id: string; name: string; sku: string; unit: string }

export function WorkOrderStatusBadge({ status }: { status: WorkOrderStatus }) {
  return <BusinessStatus status={status}>{STATUS_LABELS[status]}</BusinessStatus>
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
  const { pending, submit, errors, formError, ok } = useModuleAction<ProductionResult>()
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
    <ActionForm
      pending={pending}
      errors={errors}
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
          placeholder="1"
          name="outputQty"
          inputMode="decimal"
          defaultValue={initial.outputQty}
        />
        <Input
          label="Notes"
          placeholder="Batch instructions"
          name="notes"
          defaultValue={initial.notes}
          maxLength={2000}
        />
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
              placeholder="1"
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
              placeholder="0"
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
              placeholder="e.g. Assembly"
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
              placeholder="30"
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
      <FormFooter saved={ok}>
        <SubmitButton>Save as a new version</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function ArchiveRecipe({ productId }: { productId: string }) {
  const { pending, submit, formError } = useModuleAction<ProductionResult>()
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
  const { pending, submit, errors, formError, ok } = useModuleAction<ProductionResult>()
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
          placeholder="1"
          name="quantity"
          inputMode="decimal"
          defaultValue={initial.quantity}
        />
        <Input label="Due" name="dueOn" type="date" defaultValue={initial.dueOn} />
        <Choice
          label="Made at"
          name="locationId"
          defaultValue={initial.locationId}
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
          placeholder="Work order instructions"
          name="notes"
          defaultValue={initial.notes}
          maxLength={2000}
          className="sm:col-span-2"
        />
      </div>
      <ErrorText>{formError}</ErrorText>
      <FormFooter saved={ok && !!id}>
        {!id && <EditorCancel href="/production/work-orders" />}
        <SubmitButton>{id ? "Save" : "Create work order"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function WorkOrderActions({
  id,
  status,
  canWrite,
  nothingUsed,
  canRelease,
  canClose,
  targetMet,
  quality,
}: {
  id: string
  status: WorkOrderStatus
  canWrite: boolean
  nothingUsed: boolean
  canRelease: boolean
  canClose: boolean
  targetMet?: boolean
  quality?: boolean
}) {
  const { pending, submit, formError, message } = useModuleAction<ProductionResult>()
  if (!canWrite) return null
  return (
    <div className="grid justify-items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "draft" && canRelease && (
          <ConfirmButton
            confirmation={{
              title: "Release this work order?",
              description: "Production can begin against this order.",
              confirmLabel: "Release order",
            }}
            disabled={pending}
            onConfirm={() => submit(() => releaseWorkOrderAction(id))}
          >
            Release to make
          </ConfirmButton>
        )}
        {status === "in_progress" && canClose && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={async () => {
              if (quality && !targetMet) {
                const reason = await prompt({
                  title: "Finish this order short?",
                  label: "Reason for closing below target",
                  tone: "danger",
                  confirmLabel: "Finish early",
                })
                if (reason) submit(() => closeWorkOrderAction(id, reason))
                return
              }
              if (
                await confirm({
                  title: targetMet ? "Close this work order?" : "Finish early?",
                  description: "Nothing more will be made on this work order.",
                  tone: "danger",
                  confirmLabel: targetMet ? "Close order" : "Finish early",
                })
              )
                submit(() => closeWorkOrderAction(id))
            }}
          >
            {targetMet ? "Close order" : "Finish early"}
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
                placeholder: "Reason for cancelling the work order",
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
    issuedMilli: number
    revision?: number
    onHandMilli: number
  }[]
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<ProductionResult>()
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      materials.map((m) => [
        m.id,
        String(Math.min(m.remainingMilli, Math.max(0, m.onHandMilli)) / 1000),
      ]),
    ),
  )
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Issue materials to production?",
            description: "The selected quantities will be taken out of stock.",
            confirmLabel: "Issue materials",
            tone: "danger",
          }))
        )
          return
        submit(() =>
          issueMaterialsAction(id, {
            items: materials.map((m) => ({
              materialId: m.id,
              expectedIssuedMilli: m.issuedMilli,
              expectedRevision: m.revision,
              quantity: values[m.id] || "0",
            })),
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
            label={m.remainingMilli ? "Take" : "Take extra"}
            placeholder="1"
            aria-label={`Take ${m.name} (${m.unit})`}
            value={values[m.id] ?? ""}
            inputMode="decimal"
            error={errors[`items.${i}.quantity`]}
            onChange={(e) => setValues((v) => ({ ...v, [m.id]: e.target.value }))}
          />
        </div>
      ))}
      {materials.some((m) => !m.remainingMilli) && (
        <p className="text-xs text-muted-foreground">
          Only take extra material for scrap or additional output.
        </p>
      )}
      <ErrorText>{errors.quantity ?? errors.items ?? formError}</ErrorText>
      <FormActions>
        <SubmitButton variant="ghost">Take from stock</SubmitButton>
        {ok && <span className="text-sm text-success">Taken from stock</span>}
      </FormActions>
    </ActionForm>
  )
}

export function CompleteForm({
  approvedVersion,
  issuedVersion,
  id,
  unit,
  remainingMilli,
  standardMinutes,
  backflush,
  quality,
}: {
  id: string
  unit: string
  remainingMilli: number
  standardMinutes: number
  approvedVersion?: number
  issuedVersion: string
  backflush: boolean
  quality?: boolean
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<ProductionResult>()
  // A successful issue invalidates a shortage warning, not the operator’s draft output.
  const [submittedVersion, setSubmittedVersion] = useState(issuedVersion)
  const [key, setKey] = useState(() => crypto.randomUUID())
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
            title: quality ? "Submit for inspection?" : "Record production output?",
            description: quality
              ? `Hold ${s("quantity")} ${unit} for independent inspection. No finished stock will be posted yet.`
              : `Finished: ${s("quantity")}. Scrap: ${s("scrap") || "0"}. Finished goods will be added to stock.`,
            confirmLabel: "Record output",
          }))
        )
          return
        setSubmittedVersion(issuedVersion)
        submit(
          () =>
            completeWorkOrderAction(id, {
              quantity: s("quantity"),
              scrap: s("scrap") || "0",
              expectedEffort: approvedVersion ?? null,
              labourMinutes: s("labourMinutes"),
              idempotencyKey: key,
            }),
          () => setKey(crypto.randomUUID()),
        )
      }}
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          label={quality ? `Units to inspect (${unit})` : `Good units made (${unit})`}
          placeholder="1"
          name="quantity"
          inputMode="decimal"
          defaultValue={String(remainingMilli / 1000)}
        />
        {!quality && (
          <Input
            label="Scrapped"
            placeholder="0"
            name="scrap"
            inputMode="decimal"
            defaultValue="0"
          />
        )}
        {!approvedVersion && (
          <Input
            label="Labour minutes"
            name="labourMinutes"
            inputMode="numeric"
            placeholder={standardMinutes ? `Recipe: ${standardMinutes} for all` : "From the recipe"}
          />
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {quality
          ? "Include all units, even defects. Inputs are consumed once. A receiver posts passed units to stock."
          : backflush
            ? "Stock is deducted only for materials not already issued, including those needed for scrap."
            : "Issue enough material for both good units and scrap before reporting output."}{" "}
        {!quality && "Good units go into stock at what they cost."}
      </p>
      <ErrorText>{submittedVersion === issuedVersion ? formError : null}</ErrorText>
      <FormActions>
        <SubmitButton pendingLabel="Recording…">
          {quality ? "Submit for inspection" : "Report output"}
        </SubmitButton>
        {ok && (
          <span className="text-sm text-success">
            {quality ? "Held for inspection" : "Recorded and put into stock"}
          </span>
        )}
      </FormActions>
    </ActionForm>
  )
}

export function PlanningActions({ hasBought, hasMade }: { hasBought: boolean; hasMade: boolean }) {
  const router = useRouter()
  const req = useModuleAction<ProductionResult>()
  const sub = useModuleAction<ProductionResult>()
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {hasBought && (
          <ConfirmButton
            confirmation={{
              title: "Request missing materials?",
              description:
                "This submits a request only for quantities not already requested or on order. Approval rules still apply.",
              confirmLabel: "Create request",
            }}
            disabled={req.pending}
            onConfirm={() =>
              req.submit(
                () => requestShortagesAction(),
                (r) => {
                  if (r.id) router.push(`/purchasing/requests/${r.id}`)
                },
              )
            }
          >
            Request missing materials
          </ConfirmButton>
        )}
        {hasMade && (
          <ConfirmButton
            confirmation={{
              title: "Plan subassemblies?",
              description: "This creates work orders for missing subassemblies.",
              confirmLabel: "Create work orders",
            }}
            variant="ghost"
            disabled={sub.pending}
            onConfirm={() => sub.submit(() => planSubassembliesAction())}
          >
            Plan work orders for made parts
          </ConfirmButton>
        )}
      </div>
      {req.message && <p className="text-sm text-muted-foreground">{req.message}</p>}
      {sub.ok && <p className="text-sm text-success">Draft work orders created.</p>}
      <ErrorText>{req.formError ?? sub.formError}</ErrorText>
    </div>
  )
}
