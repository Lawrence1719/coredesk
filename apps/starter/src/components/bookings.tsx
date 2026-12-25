"use client"

import {
  CURRENCIES,
  formatClock,
  formatTime,
  type ServiceInput,
  type SettingsInput,
  SLOT_STEPS,
  type StaffBookingInput,
  WEEKDAY_LABELS,
} from "@templates/bookings/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ConfirmButton, confirm, confirmForm, prompt } from "@templates/ui/confirm"
import { DatePicker } from "@templates/ui/date-picker"
import {
  ActionForm,
  CancelButton,
  Choice,
  control,
  DateTimeField,
  ErrorText,
  FormFooter,
  Input,
  Labeled,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { Check, Copy, Plus, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState, useTransition } from "react"
import {
  addTimeOffAction,
  type BookingResult,
  createBookingAction,
  deleteTimeOffAction,
  rotateLinkAction,
  saveResourceAction,
  saveServiceAction,
  saveSettingsAction,
  setBookingStatusAction,
  setHoursAction,
  setResourceStatusAction,
  setServiceStatusAction,
  staffSlotsAction,
} from "@/app/actions/bookings"
import { useBookingTimes } from "./booking-times"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type Option = { id: string; name: string }

// ---------- Staff booking ----------

export function StaffBookingForm({
  services,
  resources,
  customers,
  timeZone,
  defaultDay,
}: {
  services: (Option & { durationMinutes: number; resourceIds: string[] })[]
  resources: Option[]
  customers: (Option & { email: string | null; phone: string | null })[]
  timeZone: string
  defaultDay: string
}) {
  const router = useRouter()
  const { pending, submit, errors, formError } = useModuleAction<BookingResult>()
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "")
  const svc = services.find((s) => s.id === serviceId)
  const allowed = resources.filter(
    (r) => !svc?.resourceIds.length || svc.resourceIds.includes(r.id),
  )
  const [resourceId, setResourceId] = useState(allowed[0]?.id ?? "")
  const [day, setDay] = useState(defaultDay)
  const [cust, setCust] = useState({ id: "", name: "", email: "", phone: "" })

  useEffect(() => {
    if (!allowed.some((r) => r.id === resourceId)) setResourceId(allowed[0]?.id ?? "")
  }, [allowed, resourceId])
  const loadTimes = useCallback(
    () => staffSlotsAction(serviceId, resourceId, day),
    [serviceId, resourceId, day],
  )
  const { slots, feedback, startsAt, setStartsAt } = useBookingTimes(
    serviceId && resourceId && day ? loadTimes : null,
  )

  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const input: StaffBookingInput = {
          serviceId,
          resourceId,
          startsAt,
          customerId: cust.id || null,
          customerName: cust.name,
          customerEmail: cust.email,
          customerPhone: cust.phone,
          notes: String(f.get("notes") ?? ""),
        }
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Create this booking?",
            description: `Reserve the selected time for ${cust.name || "this customer"}.`,
            confirmLabel: "Create booking",
          }))
        )
          return
        submit(
          () => createBookingAction(input),
          (r) => r.id && router.push(`/bookings/${r.id}`),
        )
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Choice
          label="Service"
          value={serviceId}
          onChange={(e) => setServiceId(e.target.value)}
          error={errors.serviceId}
        >
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.durationMinutes} min)
            </option>
          ))}
        </Choice>
        <Choice
          label="With"
          value={resourceId}
          onChange={(e) => setResourceId(e.target.value)}
          error={errors.resourceId}
        >
          {allowed.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Choice>
        <Labeled label="Day">
          {(id) => (
            <DatePicker
              id={id}
              today={defaultDay}
              value={day}
              clearable={false}
              onChange={(e) => setDay(e.target.value)}
            />
          )}
        </Labeled>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">
          Time <span className="font-normal text-muted-foreground">({timeZone})</span>
        </legend>
        {feedback ?? (
          <div className="flex flex-wrap gap-1.5">
            {slots?.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={startsAt === s}
                onClick={() => setStartsAt(s)}
                className={cn(
                  "h-9 rounded-md border px-3 text-sm tabular-nums",
                  startsAt === s
                    ? "border-foreground bg-foreground text-background"
                    : "hover:bg-accent",
                )}
              >
                {formatTime(new Date(s), timeZone)}
              </button>
            ))}
          </div>
        )}
        {(errors.startsAt || (!startsAt && Object.keys(errors).length > 0)) && (
          <span className="text-xs text-danger">{errors.startsAt ?? "Choose a time"}</span>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        {customers.length > 0 && (
          <Choice
            label="Existing customer"
            value={cust.id}
            className="sm:col-span-2"
            onChange={(e) => {
              const c = customers.find((x) => x.id === e.target.value)
              setCust(
                c
                  ? { id: c.id, name: c.name, email: c.email ?? "", phone: c.phone ?? "" }
                  : { ...cust, id: "" },
              )
            }}
          >
            <option value="">New person / walk-in</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Choice>
        )}
        <Input
          label="Name"
          placeholder="Customer’s full name"
          value={cust.name}
          onChange={(e) => setCust({ ...cust, name: e.target.value })}
          error={errors.customerName}
        />
        <Input
          label="Phone"
          type="tel"
          value={cust.phone}
          onChange={(e) => setCust({ ...cust, phone: e.target.value })}
          error={errors.customerPhone}
        />
        <Input
          label="Email"
          type="email"
          value={cust.email}
          onChange={(e) => setCust({ ...cust, email: e.target.value })}
          error={errors.customerEmail}
          hint="Optional. Not emailed for staff bookings."
        />
        <Input
          label="Notes"
          placeholder="Requests or booking notes"
          name="notes"
          maxLength={1000}
        />
      </div>
      <FormFooter error={formError}>
        <EditorCancel href="/bookings" />
        <SubmitButton pendingLabel="Booking…" disabled={!startsAt}>
          Book
        </SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function BookingStatusActions({
  id,
  status,
  started,
}: {
  id: string
  status: string
  started: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const act = (next: string, reason?: string) =>
    start(async () => {
      setError(null)
      const r = await setBookingStatusAction(id, next, reason)
      if (!r.ok) setError(r.error)
      router.refresh()
    })
  const live = status === "pending" || status === "confirmed"
  return (
    <div className="grid justify-items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "pending" && (
          <ConfirmButton
            confirmation={{ title: "Confirm booking?", confirmLabel: "Confirm booking" }}
            disabled={pending}
            onConfirm={() => act("confirmed")}
          >
            Confirm
          </ConfirmButton>
        )}
        {status === "confirmed" && started && (
          <>
            <ConfirmButton
              confirmation={{
                title: "Mark completed?",
                description:
                  "Completion does not record payment. Collect on the booking or use the draft invoice for a company.",
                confirmLabel: "Mark completed",
              }}
              disabled={pending}
              onConfirm={() => act("completed")}
            >
              Mark completed
            </ConfirmButton>
            <ConfirmButton
              confirmation={{
                title: "Mark as no-show?",
                confirmLabel: "Mark as no-show",
                tone: "danger",
              }}
              variant="ghost"
              disabled={pending}
              onConfirm={() => act("no_show")}
            >
              No-show
            </ConfirmButton>
          </>
        )}
        {live && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Cancel this booking?",
                description: "You can add a reason for the customer.",
                label: "Reason",
                placeholder: "Message to the customer",
                required: false,
                tone: "danger",
                confirmLabel: "Yes, cancel",
                cancelLabel: "Keep it",
              })
              if (reason !== null) act("cancelled", reason)
            }}
          >
            Cancel booking
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

// ---------- Setup ----------

export function BookingSettingsForm({
  initial,
  timeZones,
}: {
  initial: Record<keyof SettingsInput, string | boolean>
  timeZones: string[]
}) {
  const { pending, submit, errors, formError } = useModuleAction<BookingResult>()
  const [saved, setSaved] = useState(false)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-4"
      onChange={() => setSaved(false)}
      onSubmit={async (e) => {
        e.preventDefault()
        const v = Object.fromEntries(new FormData(e.currentTarget)) as unknown as SettingsInput
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Update booking settings?",
            description: "This changes how customers can book.",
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
      <div className="grid gap-4 @[30rem]:grid-cols-2">
        <Choice label="Time zone" name="timeZone" defaultValue={String(initial.timeZone)}>
          {timeZones.map((tz) => (
            <option key={tz}>{tz}</option>
          ))}
        </Choice>
        <Choice label="Slots every" name="slotMinutes" defaultValue={String(initial.slotMinutes)}>
          {SLOT_STEPS.map((m) => (
            <option key={m} value={m}>
              {m} minutes
            </option>
          ))}
        </Choice>
      </div>
      <div className="grid gap-4 @[40rem]:grid-cols-3">
        <Input
          label="Minimum notice (minutes)"
          placeholder="60"
          name="minNoticeMinutes"
          type="number"
          min={0}
          defaultValue={String(initial.minNoticeMinutes)}
        />
        <Input
          label="Book up to (days ahead)"
          placeholder="30"
          name="maxDaysAhead"
          type="number"
          min={1}
          defaultValue={String(initial.maxDaysAhead)}
        />
        <Input
          label="Cancellation notice (minutes)"
          placeholder="120"
          name="cancelNoticeMinutes"
          type="number"
          min={0}
          defaultValue={String(initial.cancelNoticeMinutes)}
        />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 shrink-0"
            name="publicEnabled"
            defaultChecked={initial.publicEnabled === true}
          />{" "}
          Take bookings online
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 shrink-0"
            name="requireApproval"
            defaultChecked={initial.requireApproval === true}
          />{" "}
          Approve online bookings before they're confirmed
        </label>
      </div>
      <FormFooter saved={saved} error={formError}>
        <SubmitButton>Save settings</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function PublicLink({ url, enabled }: { url: string; enabled: boolean }) {
  const router = useRouter()
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()
  return (
    <div className="grid gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <code
          className={cn(
            "min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 text-xs",
            !enabled && "opacity-50",
          )}
        >
          {url}
        </code>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Copy link"
          onClick={async () => {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>{enabled ? "Anyone with this link can book." : "Online booking is off."}</span>
        <button
          type="button"
          disabled={pending}
          className="underline hover:text-foreground"
          onClick={async () => {
            if (
              !(await confirm({
                title: "Make a new link?",
                description: "The current one stops working.",
                confirmLabel: "Make new link",
              }))
            )
              return
            start(async () => {
              await rotateLinkAction()
              router.refresh()
            })
          }}
        >
          Make a new link
        </button>
      </div>
    </div>
  )
}

type ServiceRow = {
  id: string
  name: string
  description: string | null
  durationMinutes: number
  bufferMinutes: number
  priceCents: number
  currency: string
  resourceIds: string[]
  status: string
}

export function ServiceEditor({
  service,
  resources,
}: {
  service?: ServiceRow
  resources: Option[]
}) {
  const [open, setOpen] = useState(false)
  const { pending, submit, errors, formError, reset } = useModuleAction<BookingResult>()
  const router = useRouter()
  const [busy, start] = useTransition()
  if (!open)
    return service ? (
      <div className="flex gap-1">
        <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>
          Edit
        </Button>
        <ConfirmButton
          confirmation={{
            title: `${service.status === "active" ? "Archive" : "Restore"} ${service.name}?`,
            confirmLabel: service.status === "active" ? "Archive" : "Restore",
            tone: service.status === "active" ? "danger" : "default",
          }}
          variant="quiet"
          size="sm"
          disabled={busy}
          onConfirm={() =>
            start(async () => {
              await setServiceStatusAction(service.id, service.status === "active")
              router.refresh()
            })
          }
        >
          {service.status === "active" ? "Archive" : "Restore"}
        </ConfirmButton>
      </div>
    ) : (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Plus /> Add service
      </Button>
    )
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid w-full min-w-0 gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const v = {
          ...Object.fromEntries(f),
          resourceIds: f.getAll("resourceIds").map(String),
        } as unknown as ServiceInput
        submit(
          () => saveServiceAction(service?.id ?? null, v),
          () => setOpen(false),
        )
      }}
    >
      <Input
        label="Name"
        placeholder="e.g. Initial consultation"
        name="name"
        defaultValue={service?.name}
        maxLength={120}
        autoFocus
      />
      <div className="grid gap-4 @[28rem]:grid-cols-2 @[46rem]:grid-cols-4">
        <Input
          label="Length (minutes)"
          placeholder="30"
          name="durationMinutes"
          type="number"
          min={5}
          defaultValue={service?.durationMinutes ?? 60}
        />
        <Input
          label="Gap after (minutes)"
          placeholder="10"
          name="bufferMinutes"
          type="number"
          min={0}
          defaultValue={service?.bufferMinutes ?? 0}
          hint="Clean-up or travel time."
        />
        <Input
          label="Price"
          name="price"
          inputMode="decimal"
          defaultValue={service ? (service.priceCents / 100).toFixed(2) : ""}
        />
        <Choice label="Currency" name="currency" defaultValue={service?.currency ?? "USD"}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Choice>
      </div>
      {resources.length > 0 && (
        <fieldset className="grid min-w-0 gap-1.5 text-sm [overflow-wrap:anywhere]">
          <legend className="mb-1 font-medium">Who does it</legend>
          <p className="text-xs text-muted-foreground">Leave all unticked for everyone.</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {resources.map((r) => (
              <label key={r.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="resourceIds"
                  value={r.id}
                  defaultChecked={service?.resourceIds.includes(r.id)}
                />
                {r.name}
              </label>
            ))}
          </div>
          {errors.resourceIds && <span className="text-xs text-danger">{errors.resourceIds}</span>}
        </fieldset>
      )}
      <Textarea
        label="Description"
        placeholder="What the service includes"
        name="description"
        rows={2}
        maxLength={1000}
        defaultValue={service?.description ?? ""}
      />
      <FormFooter error={formError}>
        <CancelButton
          onClick={() => {
            reset()
            setOpen(false)
          }}
        />
        <SubmitButton>Save service</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

type HourRow = { weekday: number; startMinute: number; endMinute: number }

/** Name, linked team member and weekly hours for one person or room. */
export function ResourceEditor({
  resource,
  members,
}: {
  resource?: { id: string; name: string; userId: string | null; status: string; hours: HourRow[] }
  members: Option[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const save = useModuleAction<BookingResult>()
  const hoursSave = useModuleAction<BookingResult>()
  const [rows, setRows] = useState(
    (resource?.hours ?? []).map((h) => ({
      weekday: h.weekday,
      start: formatClock(h.startMinute),
      end: formatClock(h.endMinute),
    })),
  )
  const [busy, start] = useTransition()
  const [savedHours, setSavedHours] = useState(false)

  if (!resource && !open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Plus /> Add person or room
      </Button>
    )

  return (
    <div className="grid w-full min-w-0 gap-3">
      {(open || !resource) && (
        <ActionForm
          pending={save.pending}
          errors={save.errors}
          noValidate
          className="grid min-w-0 gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            save.submit(
              () =>
                saveResourceAction(resource?.id ?? null, {
                  name: String(f.get("name") ?? ""),
                  userId: String(f.get("userId") ?? ""),
                }),
              () => setOpen(false),
            )
          }}
        >
          <Input
            label="Name"
            placeholder="Person or room name"
            name="name"
            defaultValue={resource?.name}
            maxLength={80}
            error={save.errors.name}
            autoFocus
          />
          <Choice
            label="Team member"
            name="userId"
            defaultValue={resource?.userId ?? ""}
            error={save.errors.userId}
          >
            <option value="">Not a person (room, equipment)</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Choice>
          <FormFooter error={save.formError}>
            <CancelButton
              onClick={() => {
                save.reset()
                setOpen(false)
              }}
            />
            <SubmitButton>Save</SubmitButton>
          </FormFooter>
        </ActionForm>
      )}
      {resource && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={cn("font-medium", resource.status !== "active" && "text-muted-foreground")}
            >
              {resource.name}
              {resource.status !== "active" && (
                <span className="ml-2 text-xs font-normal">(archived)</span>
              )}
            </p>
            <div className="flex gap-1">
              <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>
                Edit
              </Button>
              <ConfirmButton
                confirmation={{
                  title: `${resource.status === "active" ? "Archive" : "Restore"} ${resource.name}?`,
                  confirmLabel: resource.status === "active" ? "Archive" : "Restore",
                  tone: resource.status === "active" ? "danger" : "default",
                }}
                variant="quiet"
                size="sm"
                disabled={busy}
                onConfirm={() =>
                  start(async () => {
                    await setResourceStatusAction(resource.id, resource.status === "active")
                    router.refresh()
                  })
                }
              >
                {resource.status === "active" ? "Archive" : "Restore"}
              </ConfirmButton>
            </div>
          </div>
          <div className="@container grid min-w-0 divide-y">
            {WEEKDAY_LABELS.map((label, wd) => {
              const dayRows = rows.map((r, i) => ({ ...r, i })).filter((r) => r.weekday === wd)
              return (
                <div
                  key={label}
                  className="grid min-w-0 items-center gap-1 py-2 text-sm @[36rem]:grid-cols-[14rem_minmax(0,1fr)] @[36rem]:gap-4"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{label}</span>
                    {dayRows.length === 0 && (
                      <span className="text-xs text-muted-foreground">Closed</span>
                    )}
                    <button
                      type="button"
                      aria-label={`Add hours for ${label}`}
                      className="ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium hover:bg-accent"
                      onClick={() =>
                        setRows((rs) => [...rs, { weekday: wd, start: "09:00", end: "17:00" }])
                      }
                    >
                      <Plus className="size-3.5" aria-hidden /> Add hours
                    </button>
                  </div>
                  <div className="grid min-w-0 gap-2 empty:hidden">
                    {dayRows.map((r) => (
                      <span
                        key={r.i}
                        className="grid min-w-0 max-w-sm grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1"
                      >
                        <input
                          type="time"
                          aria-label={`${label} start`}
                          value={r.start}
                          onChange={(e) =>
                            setRows((rs) =>
                              rs.map((x, j) => (j === r.i ? { ...x, start: e.target.value } : x)),
                            )
                          }
                          className={cn(control, "h-9 px-1 @[20rem]:px-2")}
                        />
                        –
                        <input
                          type="time"
                          aria-label={`${label} end`}
                          value={r.end}
                          onChange={(e) =>
                            setRows((rs) =>
                              rs.map((x, j) => (j === r.i ? { ...x, end: e.target.value } : x)),
                            )
                          }
                          className={cn(control, "h-9 px-1 @[20rem]:px-2")}
                        />
                        <button
                          type="button"
                          aria-label={`Remove ${label} hours`}
                          onClick={() => setRows((rs) => rs.filter((_, j) => j !== r.i))}
                          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-danger"
                        >
                          <X className="size-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <ErrorText>{hoursSave.formError ?? Object.values(hoursSave.errors)[0]}</ErrorText>
            {savedHours && hoursSave.ok && (
              <span role="status" className="text-xs text-success">
                Saved
              </span>
            )}
            <ConfirmButton
              confirmation={{
                title: `Change booking hours for ${resource.name}?`,
                description: "These hours determine which time slots are available.",
                confirmLabel: "Save hours",
              }}
              size="sm"
              variant="ghost"
              disabled={hoursSave.pending}
              onConfirm={() =>
                hoursSave.submit(
                  () => setHoursAction(resource.id, rows),
                  () => setSavedHours(true),
                )
              }
            >
              Save hours
            </ConfirmButton>
          </div>
        </>
      )}
    </div>
  )
}

export function TimeOffForm({ resources }: { resources: Option[] }) {
  const { pending, submit, errors, formError } = useModuleAction<BookingResult>()
  const [key, setKey] = useState(0)
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      key={key}
      noValidate
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Block this time off?",
            description: `${f.startsAt?.replace("T", " ")} to ${f.endsAt?.replace("T", " ")}`,
            confirmLabel: "Block time",
          }))
        )
          return
        submit(
          () =>
            addTimeOffAction({
              resourceId: f.resourceId ?? "",
              startsAt: f.startsAt ?? "",
              endsAt: f.endsAt ?? "",
              reason: f.reason,
            }),
          () => setKey((k) => k + 1),
        )
      }}
    >
      <Choice label="Who" name="resourceId">
        {resources.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </Choice>
      <Input label="Reason" name="reason" maxLength={200} placeholder="Holiday, training…" />
      <DateTimeField label="From" name="startsAt" />
      <DateTimeField label="Until" name="endsAt" />
      <FormFooter error={formError}>
        <SubmitButton>Add time off</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function DeleteTimeOffButton({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      aria-label="Remove time off"
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (
            !(await confirm({
              title: "Remove this time off?",
              description: "This time may become available for bookings again.",
              tone: "danger",
              confirmLabel: "Remove time off",
            }))
          )
            return
          await deleteTimeOffAction(id)
          router.refresh()
        })
      }
      className="rounded p-1 text-muted-foreground hover:text-danger"
    >
      <X className="size-3.5" />
    </button>
  )
}
