"use client"

import {
  ACTIVITY_KINDS,
  ACTIVITY_LABELS,
  CURRENCIES,
  CUSTOMER_STATUSES,
  DEAL_STAGES,
  type DealInput,
  STAGE_LABELS,
  STATUS_LABELS,
} from "@templates/crm/definitions"
import type { Address } from "@templates/db/address"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  control,
  DateTimeField,
  ErrorText,
  FormActions,
  FormFooter,
  Input,
  Select,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { notifyAction } from "@templates/ui/toast"
import { Pencil, Plus, Trash2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { type ReactNode, useState, useTransition } from "react"
import {
  addContactAction,
  type CrmResult,
  createCustomerAction,
  createDealAction,
  deleteActivityAction,
  deleteContactAction,
  deleteCustomerAction,
  deleteDealAction,
  logActivityAction,
  moveDealAction,
  updateContactAction,
  updateCustomerAction,
  updateDealAction,
} from "@/app/actions/crm"
import type { FieldData } from "@/lib/custom-fields"
import { AddressEditor } from "./address-fields"
import { CustomFields, collectFields } from "./custom-fields"
import { EditorCancel } from "./editor-cancel"
import { useCreationHost } from "./quick-create-context"
import { useModuleAction } from "./use-module-action"

type Member = { id: string; name: string }

const values = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form)) as Record<string, string>

// Choice reads option elements directly, before child components render.
function ownerOptions(members: Member[]) {
  return (
    <>
      <option value="">No owner</option>
      {members.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </>
  )
}

// ---------- Customer ----------

export type CustomerFormValues = {
  kind: "company" | "person"
  name: string
  email: string
  phone: string
  website: string
  address: string
  addressBook?: Address[] | null
  status: "lead" | "active" | "inactive"
  ownerId: string
  tags: string
}

export function CustomerForm({
  id,
  custom,
  initial,
  members,
}: {
  id?: string
  custom: FieldData
  initial: CustomerFormValues
  members: Member[]
}) {
  const router = useRouter()
  const { pending, submit, errors, formError } = useModuleAction<CrmResult>()
  const quick = useCreationHost(pending)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const v = values(e.currentTarget) as Omit<CustomerFormValues, "addressBook"> & {
          addressBook: string
        }
        const fields = collectFields(custom, new FormData(e.currentTarget))
        submit(
          () =>
            id
              ? updateCustomerAction(id, v, custom.orgId, fields)
              : createCustomerAction(v, custom.orgId, fields),
          (r) => (quick && r.id ? quick.created(r.id) : router.push(`/customers/${id ?? r.id}`)),
        )
      }}
    >
      <div className="grid gap-4 @[30rem]:grid-cols-[auto_minmax(0,1fr)]">
        <fieldset className="min-w-0 text-sm">
          <legend className="mb-1.5 font-medium">Type</legend>
          <div className="flex flex-wrap gap-2">
            {(["company", "person"] as const).map((k) => (
              <label
                key={k}
                className="flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 has-checked:border-foreground has-checked:bg-accent"
              >
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  defaultChecked={initial.kind === k}
                  className="accent-current"
                />
                {k === "company" ? "Company" : "Person"}
              </label>
            ))}
          </div>
        </fieldset>
        <Input
          label="Name"
          placeholder="Company or full name"
          name="name"
          defaultValue={initial.name}
          required
          maxLength={120}
          autoComplete="off"
          autoFocus={!!quick}
        />
      </div>
      <div className="grid gap-4 @[30rem]:grid-cols-2 @[44rem]:grid-cols-3">
        <Input label="Email" name="email" type="email" defaultValue={initial.email} />
        <Input label="Phone" name="phone" type="tel" defaultValue={initial.phone} />
        <Input
          label="Website"
          name="website"
          defaultValue={initial.website}
          placeholder="example.com"
        />
        <Choice label="Status" name="status" defaultValue={initial.status}>
          {CUSTOMER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </Choice>
        <Choice label="Owner" name="ownerId" defaultValue={initial.ownerId}>
          {ownerOptions(members)}
        </Choice>
        <Input
          label="Tags"
          name="tags"
          defaultValue={initial.tags}
          placeholder="vip, wholesale"
          hint="Separate with commas."
        />
      </div>
      <AddressEditor
        label="Addresses"
        initial={initial.addressBook}
        legacy={initial.address}
        multiple
        error={errors.addressBook ?? errors.address}
      />
      <CustomFields data={custom} />
      <FormFooter
        error={Object.keys(errors).length ? "Please fix the highlighted fields." : formError}
      >
        <EditorCancel href={id ? `/customers/${id}` : "/customers"} />
        <SubmitButton>{id ? "Save changes" : "Add customer"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function DeleteCustomerButton({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition()
  return (
    <Button
      variant="danger"
      disabled={pending}
      onClick={async () => {
        if (
          !(await confirm({
            title: `Delete ${name}?`,
            description: "Their contacts, deals and timeline go too. This can’t be undone.",
            confirmLabel: "Delete customer",
            tone: "danger",
          }))
        )
          return
        start(async () => {
          await notifyAction(() => deleteCustomerAction(id))
        })
      }}
    >
      <Trash2 /> Delete
    </Button>
  )
}

// ---------- Contacts ----------

type Contact = {
  salutation?: string | null
  id: string
  name: string
  title: string | null
  email: string | null
  phone: string | null
  isPrimary: boolean
}

function ContactFields({ initial, errors }: { initial?: Contact; errors: Record<string, string> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Input
        label="Name"
        placeholder="Contact’s full name"
        name="name"
        defaultValue={initial?.name}
        error={errors.name}
        autoFocus
      />
      <Input
        label="Salutation (optional)"
        name="salutation"
        placeholder="e.g. Dr, Ms or Mx"
        maxLength={24}
        defaultValue={initial?.salutation ?? ""}
        error={errors.salutation}
      />
      <Input
        label="Job title"
        placeholder="e.g. Purchasing manager"
        name="title"
        defaultValue={initial?.title ?? ""}
        error={errors.title}
      />
      <Input
        label="Email"
        name="email"
        type="email"
        defaultValue={initial?.email ?? ""}
        error={errors.email}
      />
      <Input
        label="Phone"
        name="phone"
        type="tel"
        defaultValue={initial?.phone ?? ""}
        error={errors.phone}
      />
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="isPrimary" defaultChecked={initial?.isPrimary} />
        Main contact
      </label>
    </div>
  )
}

export function ContactEditor({
  customerId,
  contact,
  canEdit,
}: {
  customerId: string
  contact?: Contact
  canEdit: boolean
}) {
  const [open, setOpen] = useState(false)
  const { pending, submit, errors, formError, reset } = useModuleAction<CrmResult>()
  const [deleting, startDelete] = useTransition()
  const router = useRouter()

  if (!open) {
    if (!contact)
      return canEdit ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          <Plus /> Add contact
        </Button>
      ) : null
    return (
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">
            {[contact.salutation, contact.name].filter(Boolean).join(" ")}
            {contact.isPrimary && (
              <span className="ml-2 rounded-full border px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">
                Main
              </span>
            )}
          </p>
          {contact.title && <p className="text-xs text-muted-foreground">{contact.title}</p>}
          <p className="flex flex-wrap gap-x-3 text-xs">
            {contact.email && (
              <a className="hover:underline" href={`mailto:${contact.email}`}>
                {contact.email}
              </a>
            )}
            {contact.phone && (
              <a className="hover:underline" href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}>
                {contact.phone}
              </a>
            )}
          </p>
        </div>
        {canEdit && (
          <>
            <Button
              variant="quiet"
              size="icon"
              className="size-7"
              aria-label={`Edit ${contact.name}`}
              onClick={() => setOpen(true)}
            >
              <Pencil />
            </Button>
            <Button
              variant="danger"
              size="icon"
              className="size-7"
              aria-label={`Remove ${contact.name}`}
              disabled={deleting}
              onClick={async () => {
                if (
                  !(await confirm({
                    title: `Remove ${contact.name}?`,
                    tone: "danger",
                    confirmLabel: "Remove",
                  }))
                )
                  return
                startDelete(async () => {
                  await notifyAction(() => deleteContactAction(contact.id), "Contact deleted")
                  router.refresh()
                })
              }}
            >
              <Trash2 />
            </Button>
          </>
        )}
      </div>
    )
  }

  const close = () => {
    reset()
    setOpen(false)
  }
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault()
        const v = values(e.currentTarget)
        submit(
          () => (contact ? updateContactAction(contact.id, v) : addContactAction(customerId, v)),
          close,
        )
      }}
    >
      <ContactFields initial={contact} errors={errors} />
      <ErrorText>{formError}</ErrorText>
      <div className="flex gap-2">
        <SubmitButton size="sm">{contact ? "Save" : "Add"}</SubmitButton>
        <CancelButton size="sm" onClick={close} />
      </div>
    </ActionForm>
  )
}

// ---------- Timeline ----------

export function ActivityComposer({ customerId }: { customerId: string }) {
  const { pending, submit, errors, formError } = useModuleAction<CrmResult>()
  const [kind, setKind] = useState<(typeof ACTIVITY_KINDS)[number]>("note")
  const [key, setKey] = useState(0)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      key={key}
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const v = { ...values(e.currentTarget), kind }
        submit(
          () => logActivityAction(customerId, v),
          () => setKey((k) => k + 1),
        )
      }}
    >
      <div role="radiogroup" aria-label="What happened" className="flex flex-wrap gap-1.5">
        {ACTIVITY_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "h-8 rounded-full border px-3 text-sm",
              kind === k
                ? "border-foreground bg-accent font-medium"
                : "text-muted-foreground hover:bg-accent",
            )}
          >
            {ACTIVITY_LABELS[k]}
          </button>
        ))}
      </div>
      <textarea
        name="body"
        rows={3}
        maxLength={5000}
        aria-label="What happened"
        aria-invalid={!!errors.body || undefined}
        placeholder={
          kind === "call"
            ? "Who you spoke to and what was agreed…"
            : kind === "meeting"
              ? "Who attended and the outcome…"
              : kind === "email"
                ? "What was sent or received…"
                : "Write a note…"
        }
        className={cn(control, "py-2")}
      />
      {errors.body && <span className="text-xs text-danger">{errors.body}</span>}
      <div className="flex flex-wrap items-end gap-3">
        <DateTimeField
          label="When (leave empty for now)"
          name="occurredAt"
          className="min-w-0 flex-1 basis-80"
        />
        <SubmitButton>{`Log ${ACTIVITY_LABELS[kind].toLowerCase()}`}</SubmitButton>
        <ErrorText>{formError}</ErrorText>
      </div>
    </ActionForm>
  )
}

export function DeleteActivityButton({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="quiet"
      size="icon"
      className="size-7 text-muted-foreground"
      aria-label="Delete entry"
      disabled={pending}
      onClick={async () => {
        if (
          !(await confirm({
            title: "Delete this entry from the timeline?",
            tone: "danger",
            confirmLabel: "Delete",
          }))
        )
          return
        start(async () => {
          await notifyAction(() => deleteActivityAction(id), "Activity deleted")
          router.refresh()
        })
      }}
    >
      <X />
    </Button>
  )
}

// ---------- Deals ----------

export type DealFormValues = {
  id?: string
  title: string
  value: string
  currency: string
  stage: string
  ownerId: string
  expectedCloseOn: string
}

export function DealDialog({
  customerId,
  members,
  initial,
  canDelete,
  trigger,
}: {
  customerId: string
  members: Member[]
  initial: DealFormValues
  canDelete?: boolean
  trigger: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const { pending, submit, errors, formError, reset } = useModuleAction<CrmResult>()
  const [deleting, startDelete] = useTransition()
  const router = useRouter()
  const editing = !!initial.id

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending || deleting) return
        setOpen(o)
        if (!o) reset()
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <ModalContent title={editing ? "Edit deal" : "New deal"} busy={pending || deleting}>
        <ActionForm
          pending={pending}
          errors={errors}
          noValidate
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            // The server re-validates every field; this cast only satisfies the action's input type.
            const v = values(e.currentTarget) as DealInput
            if (
              v.stage !== initial.stage &&
              (v.stage === "won" || v.stage === "lost") &&
              !(await confirmForm(e.currentTarget, { ...dealDecision(v.stage) }))
            )
              return
            submit(
              () =>
                initial.id ? updateDealAction(initial.id, v) : createDealAction(customerId, v),
              () => setOpen(false),
            )
          }}
        >
          <Input
            label="Deal"
            name="title"
            defaultValue={initial.title}
            placeholder="Annual plan, website redesign…"
            autoFocus
          />
          <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
            <Input
              label="Value"
              name="value"
              inputMode="decimal"
              defaultValue={initial.value}
              placeholder="0.00"
            />
            <Choice label="Currency" name="currency" defaultValue={initial.currency}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Choice>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice label="Stage" name="stage" defaultValue={initial.stage}>
              {DEAL_STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABELS[s]}
                </option>
              ))}
            </Choice>
            <Input
              label="Expected close"
              name="expectedCloseOn"
              type="date"
              defaultValue={initial.expectedCloseOn}
            />
          </div>
          <Choice label="Owner" name="ownerId" defaultValue={initial.ownerId}>
            {ownerOptions(members)}
          </Choice>
          <ErrorText>{formError}</ErrorText>
          <FormActions className="gap-2">
            <SubmitButton>{editing ? "Save" : "Add deal"}</SubmitButton>
            <CancelButton onClick={() => setOpen(false)} />
            {editing && canDelete && (
              <Button
                type="button"
                variant="danger"
                className="ml-auto"
                disabled={deleting}
                onClick={async () => {
                  if (
                    !(await confirm({
                      title: `Delete the deal "${initial.title}"?`,
                      tone: "danger",
                      confirmLabel: "Delete",
                    }))
                  )
                    return
                  startDelete(async () => {
                    const r = await notifyAction(
                      () => deleteDealAction(initial.id ?? ""),
                      "Deal deleted",
                    )
                    if (!r) return
                    setOpen(false)
                    router.refresh()
                  })
                }}
              >
                <Trash2 /> Delete
              </Button>
            )}
          </FormActions>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}

function dealDecision(stage: "won" | "lost") {
  return {
    title: `Mark this deal as ${stage}?`,
    description:
      stage === "won"
        ? "This may create an order if automation is enabled."
        : "The deal will leave the active pipeline.",
    confirmLabel: `Mark ${stage}`,
  }
}

/** Moves a deal between stages: the pipeline board's main control, keyboard friendly. */
export function StageSelect({
  id,
  stage,
  title,
  disabled,
}: {
  id: string
  stage: string
  title: string
  disabled?: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [order, setOrder] = useState<{ id: string; number: string } | null>(null)
  return (
    <span className="grid gap-1">
      <Select
        aria-label={`Stage for ${title}`}
        value={stage}
        disabled={disabled || pending}
        className="h-8 text-xs"
        onChange={async (e) => {
          const next = e.target.value
          if ((next === "won" || next === "lost") && !(await confirm(dealDecision(next)))) return
          start(async () => {
            const r = await notifyAction(() => moveDealAction(id, next))
            if (r?.orderId && r.orderNumber) setOrder({ id: r.orderId, number: r.orderNumber })
            router.refresh()
          })
        }}
      >
        {DEAL_STAGES.map((s) => (
          <option key={s} value={s}>
            {STAGE_LABELS[s]}
          </option>
        ))}
      </Select>
      {order && (
        <a
          href={`/orders/${order.id}`}
          className="text-xs text-success hover:underline"
          role="status"
        >
          Draft order {order.number} created →
        </a>
      )}
    </span>
  )
}
