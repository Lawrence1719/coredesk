"use client"
import type { Address } from "@templates/db/address"
import {
  CURRENCIES,
  EMPLOYMENT_LABELS,
  EMPLOYMENT_TYPES,
  formatHours,
  PAY_LABELS,
  PAY_TYPES,
  WEEKDAY_LABELS,
  WEEKDAYS,
} from "@templates/hr/definitions"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ConfirmButton, confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  Choice,
  ErrorText,
  FormFooter,
  Input,
  Select,
  SubmitButton,
} from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import { Clock, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import {
  addAdjustmentAction,
  addHolidayAction,
  cancelLeaveAction,
  clockInAction,
  clockOutAction,
  decideLeaveAction,
  deleteDepartmentAction,
  deleteEmployeeAction,
  deleteHolidayAction,
  deleteTimeEntryAction,
  type HrResult,
  recordLeaveAction,
  requestLeaveAction,
  saveDepartmentAction,
  saveEmployeeAction,
  saveHrSettingsAction,
  saveLeaveTypeAction,
  saveTimeEntryAction,
  setLeaveTypeStatusAction,
} from "@/app/actions/hr"
import { AddressEditor } from "./address-fields"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type Option = { id: string; name: string }

const str = (f: FormData, k: string) => String(f.get(k) ?? "")

// ---------- Time clock ----------

/** Clock in and out. The running timer ticks in the browser; the server keeps the real times. */
export function ClockCard({
  openSince,
  todayMinutes,
  weekMinutes,
}: {
  openSince: string | null
  todayMinutes: number
  weekMinutes: number
}) {
  const { pending, submit, formError } = useModuleAction<HrResult>()
  const [note, setNote] = useState("")
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!openSince) return
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [openSince])
  const running = openSince
    ? Math.max(0, Math.floor((now - new Date(openSince).getTime()) / 60_000))
    : 0
  const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" })
  return (
    <div className="grid gap-4 rounded-xl border p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {openSince ? "Clocked in" : "Clocked out"}
          </p>
          <p className="text-3xl font-semibold tabular-nums" aria-live="polite">
            {openSince ? formatHours(running) : "—"}
          </p>
          {openSince && (
            <p className="text-sm text-muted-foreground">
              since {time.format(new Date(openSince))}
            </p>
          )}
        </div>
        <span
          className={cn(
            "grid size-10 place-items-center rounded-full [&_svg]:size-5",
            openSince ? "bg-success/15 text-success" : "bg-muted text-muted-foreground",
          )}
        >
          <Clock />
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Today</dt>
          <dd className="font-medium tabular-nums">{formatHours(todayMinutes)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">This week</dt>
          <dd className="font-medium tabular-nums">{formatHours(weekMinutes)}</dd>
        </div>
      </dl>
      <ActionForm
        pending={pending}
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit(
            () => (openSince ? clockOutAction(note) : clockInAction(note)),
            () => setNote(""),
          )
        }}
      >
        <input
          aria-label="Note (optional)"
          placeholder="Note (optional)"
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <SubmitButton className="h-10 px-6" variant={openSince ? "ghost" : "primary"}>
          {openSince ? "Clock out" : "Clock in"}
        </SubmitButton>
      </ActionForm>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

// ---------- Leave ----------

/** Ask for leave (self) or record approved leave for someone (HR, with `employeeId`). */
export function LeaveForm({ types, employeeId }: { types: Option[]; employeeId?: string }) {
  const { pending, submit, errors, formError, ok } = useModuleAction<HrResult>()
  const [startDay, setStartDay] = useState("")
  const [endDay, setEndDay] = useState("")
  const single = !!startDay && (!endDay || startDay === endDay)
  if (types.length === 0)
    return <EmptyState compact className="p-0" title="No leave types are set up yet." />
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      onReset={() => {
        setStartDay("")
        setEndDay("")
      }}
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const input = {
          leaveTypeId: str(f, "leaveTypeId"),
          startDay: str(f, "startDay"),
          endDay: str(f, "endDay") || str(f, "startDay"),
          halfDay: f.get("halfDay") === "on",
          reason: str(f, "reason"),
        }
        if (
          !(await confirmForm(e.currentTarget, {
            title: employeeId ? "Record leave?" : "Submit leave request?",
            description: `${input.startDay} to ${input.endDay}${input.halfDay ? " · Half day" : ""}`,
            confirmLabel: employeeId ? "Record leave" : "Submit request",
          }))
        )
          return
        submit(
          () => (employeeId ? recordLeaveAction(employeeId, input) : requestLeaveAction(input)),
          () => form.reset(),
        )
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Choice label="Kind of leave" name="leaveTypeId">
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Choice>
        <Input
          label="First day"
          name="startDay"
          type="date"
          value={startDay}
          onChange={({ target: { value } }) => {
            setStartDay(value)
            if (!value || !endDay || endDay < value || endDay === startDay) setEndDay(value)
          }}
        />
        <Input
          label="Last day"
          name="endDay"
          type="date"
          value={endDay}
          min={startDay || undefined}
          onChange={(e) => setEndDay(e.target.value)}
        />
      </div>
      {single && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="halfDay" className="size-4" /> Half day
        </label>
      )}
      <ErrorText>{errors.halfDay}</ErrorText>
      <Input
        label="Reason (optional)"
        placeholder="Reason for leave"
        name="reason"
        maxLength={500}
      />
      <ErrorText>{formError}</ErrorText>
      <p className="text-xs text-muted-foreground">
        Only work days count; weekends and holidays are skipped.
      </p>
      <FormFooter>
        {ok && (
          <span role="status" className="text-sm text-success">
            {employeeId ? "Recorded" : "Sent for approval"}
          </span>
        )}
        <SubmitButton>{employeeId ? "Record approved leave" : "Ask for leave"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function CancelLeaveButton({ id, label = "Cancel" }: { id: string; label?: string }) {
  const { pending, submit, formError } = useModuleAction<HrResult>()
  return (
    <span className="inline-grid gap-1">
      <Button
        variant="quiet"
        size="sm"
        disabled={pending}
        onClick={async () => {
          if (
            await confirm({
              title: "Cancel this leave?",
              tone: "danger",
              confirmLabel: "Yes, cancel",
              cancelLabel: "Keep it",
            })
          )
            submit(() => cancelLeaveAction(id))
        }}
      >
        {pending ? "Cancelling…" : label}
      </Button>
      <ErrorText>{formError}</ErrorText>
    </span>
  )
}

export function DecisionForm({ id, summary }: { id: string; summary: string }) {
  const { pending, submit, formError } = useModuleAction<HrResult>()
  const [note, setNote] = useState("")
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Note to them (optional)"
          placeholder="Note (optional)"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <ConfirmButton
          confirmation={{
            title: "Approve this leave request?",
            description: note.trim() ? `${summary}. Note: ${note.trim()}` : summary,
            confirmLabel: "Approve leave",
          }}
          size="sm"
          disabled={pending}
          onConfirm={() => submit(() => decideLeaveAction(id, true, note))}
        >
          Approve
        </ConfirmButton>
        <ConfirmButton
          confirmation={{
            title: "Decline this leave request?",
            description: note.trim() ? `${summary}. Note: ${note.trim()}` : summary,
            confirmLabel: "Decline leave",
            tone: "danger",
          }}
          size="sm"
          variant="ghost"
          disabled={pending}
          onConfirm={() => submit(() => decideLeaveAction(id, false, note))}
        >
          Decline
        </ConfirmButton>
      </div>
      <ErrorText>{formError}</ErrorText>
    </div>
  )
}

export function AdjustmentForm({
  employeeId,
  types,
  year,
}: {
  employeeId: string
  types: Option[]
  year: number
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<HrResult>()
  if (types.length === 0) return null
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3 sm:grid-cols-[1fr_6rem_1fr_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Adjust the leave balance?",
            description: `Change for ${year}: ${str(f, "days")} days. ${str(f, "reason")}`,
            confirmLabel: "Adjust balance",
            tone: "danger",
          }))
        )
          return
        submit(
          () =>
            addAdjustmentAction(employeeId, {
              leaveTypeId: str(f, "leaveTypeId"),
              year,
              days: str(f, "days"),
              reason: str(f, "reason"),
            }),
          () => form.reset(),
        )
      }}
    >
      <Choice label="Leave" name="leaveTypeId">
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </Choice>
      <Input label="Days (±)" name="days" inputMode="decimal" placeholder="1" />
      <Input label="Why" name="reason" maxLength={200} placeholder="Carried over" />
      <SubmitButton variant="ghost">Adjust</SubmitButton>
      <div className="sm:col-span-4">
        <ErrorText>{formError}</ErrorText>
        {ok && <span className="text-sm text-success">Saved</span>}
      </div>
    </ActionForm>
  )
}

// ---------- Time entries (HR) ----------

export function TimeEntryForm({
  employeeId,
  entry,
  onDone,
}: {
  employeeId: string
  entry?: { id: string; day: string; start: string; end: string; overnight: boolean; note: string }
  onDone?: () => void
}) {
  const { pending, submit, errors, formError } = useModuleAction<HrResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-3 sm:grid-cols-[1fr_6rem_6rem_1fr_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        if (
          !(await confirmForm(e.currentTarget, {
            title: entry ? "Update this time entry?" : "Record time for this employee?",
            description: "This changes the employee’s attendance record.",
            confirmLabel: "Save time",
          }))
        )
          return
        submit(
          () =>
            saveTimeEntryAction(employeeId, entry?.id ?? null, {
              day: str(f, "day"),
              start: str(f, "start"),
              end: str(f, "end"),
              overnight: f.get("overnight") === "on",
              note: str(f, "note"),
            }),
          () => {
            if (!entry) form.reset()
            onDone?.()
          },
        )
      }}
    >
      <Input label="Day" name="day" type="date" defaultValue={entry?.day} />
      <Input label="In" name="start" type="time" defaultValue={entry?.start} />
      <Input label="Out" name="end" type="time" defaultValue={entry?.end} />
      <Input
        label="Note"
        placeholder="Shift details or corrections"
        name="note"
        maxLength={300}
        defaultValue={entry?.note}
      />
      <SubmitButton variant="ghost">{entry ? "Save" : "Add time"}</SubmitButton>
      <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-5">
        <input
          type="checkbox"
          name="overnight"
          defaultChecked={entry?.overnight}
          className="size-4"
        />
        Ends the next day
      </label>
      {formError && (
        <div className="sm:col-span-5">
          <ErrorText>{formError}</ErrorText>
        </div>
      )}
    </ActionForm>
  )
}

export function TimeEntryRow({
  employeeId,
  entry,
  label,
  canEdit,
}: {
  employeeId: string
  entry: {
    id: string
    day: string
    start: string
    end: string
    overnight: boolean
    note: string
    minutes: number
    edited: boolean
    manual: boolean
  }
  label: string
  canEdit: boolean
}) {
  const [editing, setEditing] = useState(false)
  const { pending, submit, formError } = useModuleAction<HrResult>()
  if (editing)
    return (
      <li className="py-3">
        <TimeEntryForm employeeId={employeeId} entry={entry} onDone={() => setEditing(false)} />
      </li>
    )
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
      <span>
        {label}
        {entry.note && <span className="text-muted-foreground"> · {entry.note}</span>}
        {(entry.edited || entry.manual) && (
          <span className="ml-1 text-xs text-muted-foreground">
            ({entry.edited ? "corrected" : "added by HR"})
          </span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <span className="tabular-nums">{entry.end ? formatHours(entry.minutes) : "open"}</span>
        {canEdit && (
          <>
            <Button variant="quiet" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <button
              type="button"
              aria-label="Delete this entry"
              disabled={pending}
              className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-danger/10 hover:text-danger [&_svg]:size-4"
              onClick={async () => {
                if (
                  await confirm({
                    title: "Delete this time entry?",
                    tone: "danger",
                    confirmLabel: "Delete",
                  })
                )
                  submit(() => deleteTimeEntryAction(entry.id))
              }}
            >
              <Trash2 />
            </button>
          </>
        )}
      </span>
      <ErrorText>{formError}</ErrorText>
    </li>
  )
}

// ---------- Employee editor ----------

export type EmployeeFormValues = {
  name: string
  userId: string
  workEmail: string
  phone: string
  jobTitle: string
  departmentId: string
  managerId: string
  employmentType: string
  startDate: string
  endDate: string
  status: string
  payType: string
  payRate: string
  payCurrency: string
  birthDate: string
  homeAddress: string
  addressBook?: Address[] | null
  emergencyContactName: string
  emergencyContactPhone: string
  privateNotes: string
}

export function EmployeeForm({
  id,
  initial,
  members,
  departments,
  managers,
}: {
  id: string | null
  initial: EmployeeFormValues
  members: { userId: string; name: string; email: string; taken: boolean }[]
  departments: Option[]
  managers: Option[]
}) {
  const router = useRouter()
  const { pending, submit, errors, formError } = useModuleAction<HrResult>()
  const del = useModuleAction<HrResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-6"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const v = Object.fromEntries([...f.entries()].map(([k, x]) => [k, String(x)])) as Omit<
          EmployeeFormValues,
          "addressBook"
        > & { addressBook: string }
        if (
          id &&
          (v.status !== initial.status ||
            v.userId !== initial.userId ||
            v.payType !== initial.payType ||
            v.payCurrency !== initial.payCurrency ||
            v.payRate !== initial.payRate) &&
          !(await confirmForm(e.currentTarget, {
            title: `Update employment details for ${v.name}?`,
            description: "Check employment status, linked account and pay before saving.",
            confirmLabel: "Update employee",
            tone: "danger",
          }))
        )
          return
        submit(
          () =>
            saveEmployeeAction(id, {
              ...v,
              employmentType: v.employmentType as (typeof EMPLOYMENT_TYPES)[number],
              status: (v.status || "active") as "active" | "left",
              payType: v.payType as (typeof PAY_TYPES)[number] | "",
              payCurrency: v.payCurrency as (typeof CURRENCIES)[number] | "",
            }),
          (r) => router.push(`/hr/employees/${r.id}`),
        )
      }}
    >
      <section className="grid min-w-0 gap-4 sm:grid-cols-2 @[48rem]:grid-cols-3">
        <h2 className="col-span-full font-semibold">Work details</h2>
        <Input
          label="Name"
          placeholder="Employee’s full name"
          name="name"
          defaultValue={initial.name}
          maxLength={120}
        />
        <Input
          label="Job title"
          placeholder="e.g. Store manager"
          name="jobTitle"
          defaultValue={initial.jobTitle}
          maxLength={120}
        />
        <Input label="Work email" name="workEmail" type="email" defaultValue={initial.workEmail} />
        <Input label="Phone" type="tel" name="phone" defaultValue={initial.phone} maxLength={40} />
        <Choice label="Department" name="departmentId" defaultValue={initial.departmentId}>
          <option value="">None</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Choice>
        <Choice label="Reports to" name="managerId" defaultValue={initial.managerId}>
          <option value="">Nobody</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Choice>
        <Choice label="Type" name="employmentType" defaultValue={initial.employmentType}>
          {EMPLOYMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EMPLOYMENT_LABELS[t]}
            </option>
          ))}
        </Choice>
        <Choice label="App account" name="userId" defaultValue={initial.userId}>
          <option value="">Not linked</option>
          {members.map((m) => (
            <option
              key={m.userId}
              value={m.userId}
              disabled={m.taken && m.userId !== initial.userId}
            >
              {m.name} ({m.email}){m.taken && m.userId !== initial.userId ? " · linked" : ""}
            </option>
          ))}
        </Choice>
        <Input label="Start date" name="startDate" type="date" defaultValue={initial.startDate} />
        {id && (
          <>
            <Choice label="Status" name="status" defaultValue={initial.status}>
              <option value="active">Active</option>
              <option value="left">Left</option>
            </Choice>
            <Input
              label="End date"
              name="endDate"
              type="date"
              defaultValue={initial.endDate}
              hint="Set when they leave (defaults to today)"
            />
          </>
        )}
      </section>

      <section className="grid min-w-0 gap-4 rounded-xl border p-4 sm:grid-cols-2 sm:p-6 @[48rem]:grid-cols-3">
        <div className="col-span-full">
          <h2 className="font-semibold">Private</h2>
          <p className="text-sm text-muted-foreground">Only people who manage HR can see these.</p>
        </div>
        <Choice label="Pay" name="payType" defaultValue={initial.payType}>
          <option value="">Not recorded</option>
          {PAY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t === "hourly" ? "Hourly" : "Salary"} ({PAY_LABELS[t]})
            </option>
          ))}
        </Choice>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <Input label="Rate" name="payRate" inputMode="decimal" defaultValue={initial.payRate} />
          <Choice label="Currency" name="payCurrency" defaultValue={initial.payCurrency}>
            <option value="">Choose currency</option>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </div>
        <Input label="Birthday" name="birthDate" type="date" defaultValue={initial.birthDate} />
        <AddressEditor
          label="Home address"
          name="homeAddress"
          initial={initial.addressBook}
          legacy={initial.homeAddress}
          error={errors.addressBook ?? errors.homeAddress}
        />
        <Input
          label="Emergency contact"
          placeholder="Contact’s full name"
          name="emergencyContactName"
          defaultValue={initial.emergencyContactName}
          maxLength={120}
        />
        <Input
          type="tel"
          className="@[48rem]:col-span-2"
          label="Emergency phone"
          name="emergencyContactPhone"
          defaultValue={initial.emergencyContactPhone}
          maxLength={40}
        />
        <Input
          label="Notes"
          placeholder="Private employee notes"
          name="privateNotes"
          defaultValue={initial.privateNotes}
          maxLength={2000}
          className="col-span-full"
        />
      </section>

      <ErrorText>{formError}</ErrorText>
      <FormFooter>
        {id && (
          <span className="mr-auto grid gap-1">
            <Button
              type="button"
              variant="danger"
              disabled={pending || del.pending}
              onClick={async () => {
                if (
                  await confirm({
                    title: "Delete this record?",
                    description: "Only for records added by mistake.",
                    tone: "danger",
                    confirmLabel: "Delete",
                  })
                )
                  del.submit(
                    () => deleteEmployeeAction(id),
                    () => router.push("/hr"),
                  )
              }}
            >
              Delete record
            </Button>
            <ErrorText>{del.formError}</ErrorText>
          </span>
        )}

        <EditorCancel disabled={pending || del.pending} href={id ? `/hr/employees/${id}` : "/hr"} />
        <SubmitButton disabled={pending || del.pending}>
          {id ? "Save changes" : "Add employee"}
        </SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

// ---------- Setup ----------

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2020, i, 1)),
  ),
)

export function HrSettingsForm({
  initial,
}: {
  initial: {
    timeZone: string
    workDays: number[]
    leaveYearStartMonth: number
    weeklyHours: number
  }
}) {
  const { pending, submit, errors, formError, ok } = useModuleAction<HrResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Update HR settings?",
            description: "These settings apply to the organization.",
            confirmLabel: "Save settings",
          }))
        )
          return
        submit(() =>
          saveHrSettingsAction({
            timeZone: str(f, "timeZone"),
            workDays: f.getAll("workDays").map(Number),
            leaveYearStartMonth: Number(str(f, "leaveYearStartMonth")),
            weeklyHours: Number(str(f, "weeklyHours")),
          }),
        )
      }}
    >
      <fieldset className="grid min-w-0 gap-1.5 text-sm">
        <legend className="mb-1.5 font-medium">Work days</legend>
        <div className="grid grid-cols-3 gap-2 min-[390px]:grid-cols-4 sm:grid-cols-7">
          {WEEKDAYS.map((d) => (
            <label
              key={d}
              className="flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-1 has-checked:bg-accent"
            >
              <input
                type="checkbox"
                name="workDays"
                value={d}
                defaultChecked={initial.workDays.includes(d)}
              />
              {WEEKDAY_LABELS[d]}
            </label>
          ))}
        </div>
        <ErrorText>{errors.workDays}</ErrorText>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label="Time zone"
          placeholder="Asia/Manila"
          name="timeZone"
          defaultValue={initial.timeZone}
        />
        <Choice
          label="Leave year starts"
          name="leaveYearStartMonth"
          defaultValue={String(initial.leaveYearStartMonth)}
        >
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </Choice>
        <Input
          label="Hours per week"
          placeholder="40"
          name="weeklyHours"
          inputMode="numeric"
          defaultValue={String(initial.weeklyHours)}
          hint="Time over this is overtime"
        />
      </div>
      <ErrorText>{formError}</ErrorText>
      <FormFooter saved={ok}>
        <SubmitButton>Save settings</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function DepartmentEditor({
  departments,
  people,
}: {
  departments: (Option & { people: number; headEmployeeId: string | null })[]
  /** Active staff, for choosing a department head. */
  people: Option[]
}) {
  const { pending, submit, errors, formError } = useModuleAction<HrResult>()
  const del = useModuleAction<HrResult>()
  return (
    <div className="grid min-w-0 gap-4">
      <ActionForm
        pending={pending}
        errors={errors}
        noValidate
        className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          submit(
            () => saveDepartmentAction(null, { name: str(new FormData(form), "name") }),
            () => form.reset(),
          )
        }}
      >
        <Input
          label="New department"
          placeholder="e.g. Operations"
          name="name"
          maxLength={80}
          className="min-w-0 flex-1"
        />
        <SubmitButton className="sm:mt-6.5">Add department</SubmitButton>
      </ActionForm>
      <ErrorText>{formError ?? del.formError}</ErrorText>
      <ul className="divide-y text-sm [overflow-wrap:anywhere] empty:hidden">
        {departments.map((d) => (
          <li
            key={d.id}
            className="grid grid-cols-[1fr_auto] items-center gap-2 py-2 sm:grid-cols-[1fr_11rem_auto]"
          >
            <span className="col-span-full min-w-0 sm:col-span-1">
              {d.name}{" "}
              <span className="text-muted-foreground">
                · {d.people} {d.people === 1 ? "person" : "people"}
              </span>
            </span>
            <Select
              aria-label={`Head of ${d.name}`}
              title="Approves this department's requests when a rule asks for the department head"
              className="h-8 w-full"
              value={d.headEmployeeId ?? ""}
              disabled={del.pending}
              onChange={async (e) => {
                const headEmployeeId = e.target.value
                if (
                  await confirm({
                    title: `Change the head of ${d.name}?`,
                    description: headEmployeeId
                      ? `${people.find((p) => p.id === headEmployeeId)?.name} will be the department head for approvals.`
                      : "This department will have no head for approvals.",
                    confirmLabel: "Change head",
                  })
                )
                  del.submit(() => saveDepartmentAction(d.id, { name: d.name, headEmployeeId }))
              }}
            >
              <option value="">No head</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <ConfirmButton
              confirmation={{
                title: `Delete department “${d.name}”?`,
                confirmLabel: "Delete department",
                tone: "danger",
              }}
              variant="quiet"
              size="sm"
              disabled={del.pending}
              onConfirm={() => del.submit(() => deleteDepartmentAction(d.id))}
            >
              Delete
            </ConfirmButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function LeaveTypeEditor({
  types,
}: {
  types: {
    id: string
    name: string
    allowanceHalfDays: number | null
    paid: boolean
    status: string
  }[]
}) {
  const { pending, submit, errors, formError } = useModuleAction<HrResult>()
  const toggle = useModuleAction<HrResult>()
  return (
    <div className="grid min-w-0 gap-4">
      <ActionForm
        pending={pending}
        errors={errors}
        noValidate
        className="grid gap-4 sm:grid-cols-[1fr_minmax(9rem,0.6fr)_auto_auto] sm:items-start"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          submit(
            () =>
              saveLeaveTypeAction(null, {
                name: str(f, "name"),
                allowance: str(f, "allowance"),
                paid: f.get("paid") === "on",
              }),
            () => form.reset(),
          )
        }}
      >
        <Input label="Kind of leave" name="name" maxLength={60} placeholder="Vacation" />
        <Input
          label="Days a year"
          name="allowance"
          inputMode="decimal"
          placeholder="Blank = no limit"
        />
        <label className="flex h-9 items-center gap-2 text-sm sm:mt-6.5">
          <input type="checkbox" name="paid" defaultChecked className="size-4" /> Paid
        </label>
        <SubmitButton className="sm:mt-6.5">Add leave type</SubmitButton>
      </ActionForm>
      <ErrorText>{formError ?? toggle.formError}</ErrorText>
      <ul className="divide-y text-sm [overflow-wrap:anywhere] empty:hidden">
        {types.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-2">
            <span className={cn(t.status === "archived" && "text-muted-foreground line-through")}>
              {t.name}{" "}
              <span className="text-muted-foreground">
                ·{" "}
                {t.allowanceHalfDays === null
                  ? "no limit"
                  : `${t.allowanceHalfDays / 2} days a year`}{" "}
                · {t.paid ? "paid" : "unpaid"}
              </span>
            </span>
            <ConfirmButton
              confirmation={{
                title: `${t.status === "active" ? "Archive" : "Restore"} ${t.name}?`,
                confirmLabel: t.status === "active" ? "Archive" : "Restore",
                tone: t.status === "active" ? "danger" : "default",
              }}
              variant="quiet"
              size="sm"
              disabled={toggle.pending}
              onConfirm={() =>
                toggle.submit(() => setLeaveTypeStatusAction(t.id, t.status === "active"))
              }
            >
              {t.status === "active" ? "Archive" : "Restore"}
            </ConfirmButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function HolidayEditor({
  holidays,
}: {
  holidays: { id: string; day: string; name: string }[]
}) {
  const { pending, submit, errors, formError } = useModuleAction<HrResult>()
  const del = useModuleAction<HrResult>()
  const fmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
  return (
    <div className="grid min-w-0 gap-4">
      <ActionForm
        pending={pending}
        errors={errors}
        noValidate
        className="grid gap-4 sm:grid-cols-[1fr_2fr_auto] sm:items-start"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          submit(
            () => addHolidayAction({ day: str(f, "day"), name: str(f, "name") }),
            () => form.reset(),
          )
        }}
      >
        <Input label="Date" name="day" type="date" />
        <Input label="Holiday" placeholder="e.g. New Year’s Day" name="name" maxLength={80} />
        <SubmitButton className="sm:mt-6.5">Add holiday</SubmitButton>
      </ActionForm>
      <ErrorText>{formError}</ErrorText>
      <ul className="divide-y text-sm [overflow-wrap:anywhere] empty:hidden">
        {holidays.map((h) => (
          <li key={h.id} className="flex items-center justify-between gap-2 py-2">
            <span>
              <span className="tabular-nums">{fmt.format(new Date(`${h.day}T00:00:00Z`))}</span> ·{" "}
              {h.name}
            </span>
            <ConfirmButton
              confirmation={{
                title: `Delete ${h.name} from the holiday calendar?`,
                confirmLabel: "Delete holiday",
                tone: "danger",
              }}
              variant="quiet"
              size="sm"
              disabled={del.pending}
              onConfirm={() => del.submit(() => deleteHolidayAction(h.id))}
            >
              Remove
            </ConfirmButton>
          </li>
        ))}
        {holidays.length === 0 && (
          <li>
            <EmptyState compact className="px-0 py-2" title="No holidays yet." />
          </li>
        )}
      </ul>
    </div>
  )
}
