"use client"

import {
  CURRENCIES,
  formatMoney,
  formatPeriod,
  formatVisits,
  type MembershipState,
  PAID_VIA,
  PAID_VIA_LABELS,
  PERIOD_UNITS,
  STATE_LABELS,
} from "@coredesk/memberships/definitions"
import { Button } from "@coredesk/ui/button"
import { cn } from "@coredesk/ui/cn"
import { ConfirmButton, confirm, confirmForm } from "@coredesk/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  control,
  ErrorText,
  FormFooter,
  Input,
  SubmitButton,
} from "@coredesk/ui/form"
import { EmptyState } from "@coredesk/ui/states"
import { CheckCircle2, ScanLine, XCircle } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import {
  cancelMembershipAction,
  checkInAction,
  emailCardAction,
  findMembersAction,
  type MembershipResult,
  pauseMembershipAction,
  renewMembershipAction,
  replaceCardAction,
  resumeMembershipAction,
  saveMembershipSettingsAction,
  savePlanAction,
  setAutoRenewAction,
  setPlanStatusAction,
  startMembershipAction,
  voidCheckInAction,
} from "@/app/actions/memberships"
import { BusinessStatus } from "@/components/business-status"
import { CameraScan } from "@/components/camera-scan"
import { EditorCancel } from "./editor-cancel"
import { useModuleAction } from "./use-module-action"

type CheckInResult = Awaited<ReturnType<typeof checkInAction>>

const str = (f: FormData, k: string) => String(f.get(k) ?? "")
const longDay = (d: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  )

export function StateBadge({ state }: { state: MembershipState }) {
  return <BusinessStatus status={state}>{STATE_LABELS[state]}</BusinessStatus>
}

// ---------- Check-in desk ----------

/**
 * Scan or type a card code and press Enter, or search by name. The field
 * clears and refocuses after every check-in, so a scanner can keep going.
 */
export function CheckInDesk() {
  const router = useRouter()
  const [code, setCode] = useState("")
  const [result, setResult] = useState<CheckInResult | null>(null)
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof findMembersAction>>>([])
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)

  // Looks like a card code (long, no spaces)? Don't search names for it.
  const looksLikeCode = /^[A-Za-z0-9-]{20,}$/.test(code.trim())
  useEffect(() => {
    const q = code.trim()
    if (q.length < 2 || looksLikeCode) {
      setMatches([])
      return
    }
    const t = setTimeout(() => findMembersAction(q).then(setMatches), 250)
    return () => clearTimeout(t)
  }, [code, looksLikeCode])

  const go = (by: { code: string } | { membershipId: string }) =>
    start(async () => {
      const r = await checkInAction(by)
      setResult(r)
      setCode("")
      setMatches([])
      if (r.ok) router.refresh()
      input.current?.focus()
    })

  return (
    <div className="grid gap-4">
      <ActionForm
        pending={pending}
        className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          const q = code.trim()
          if (!q) return
          if (looksLikeCode) go({ code: q })
          else if (matches.length === 1 && matches[0]) go({ membershipId: matches[0].id })
        }}
      >
        <div className="relative min-w-0">
          <ScanLine className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={input}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-label="Scan a card or search by name"
            placeholder="Card code or member name…"
            autoComplete="off"
            className={cn(control, "h-14 pl-11 text-lg")}
          />
        </div>
        <CameraScan
          kind="member"
          disabled={pending}
          className="h-11 sm:h-14"
          onScan={(value) => go({ code: value })}
        />
      </ActionForm>

      {matches.length > 0 && (
        <ul className="grid divide-y rounded-xl border text-sm">
          {matches.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span>
                <span className="font-medium">{m.customerName}</span>
                <span className="text-muted-foreground"> · {m.planName}</span>{" "}
                <StateBadge state={m.state} />
              </span>
              <Button size="sm" disabled={pending} onClick={() => go({ membershipId: m.id })}>
                Check in
              </Button>
            </li>
          ))}
        </ul>
      )}

      {result && (
        <div
          role="status"
          aria-live="assertive"
          className={cn(
            "flex items-start gap-4 rounded-xl border-2 p-5 [&_svg]:size-8 [&_svg]:shrink-0",
            result.ok ? "border-success bg-success/10" : "border-danger bg-danger/10",
          )}
        >
          {result.ok ? (
            <CheckCircle2 className="text-success" />
          ) : (
            <XCircle className="text-danger" />
          )}
          <div className="grid gap-1">
            <p className="text-xl font-semibold">
              {result.ok
                ? `Welcome, ${result.memberName}`
                : result.memberName
                  ? `${result.memberName}: not checked in`
                  : "Not checked in"}
            </p>
            <p className="text-sm">
              {result.ok
                ? `${result.planName} · until ${longDay(result.periodEnd)}${result.visitsLeft !== null ? ` · ${result.visitsLeft} ${result.visitsLeft === 1 ? "visit" : "visits"} left` : ""}`
                : result.reason}
            </p>
            {result.membershipId && (
              <Link href={`/memberships/${result.membershipId}`} className="text-sm underline">
                Open membership
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function VoidCheckInButton({ id }: { id: string }) {
  const { pending, submit, formError } = useModuleAction<MembershipResult>()
  return (
    <span className="inline-grid justify-items-end">
      <ConfirmButton
        confirmation={{
          title: "Void this check-in?",
          description: "This visit will no longer count toward the membership.",
          tone: "danger",
          confirmLabel: "Void check-in",
        }}
        variant="quiet"
        size="sm"
        disabled={pending}
        onConfirm={() => submit(() => voidCheckInAction(id))}
      >
        Undo
      </ConfirmButton>
      <ErrorText>{formError}</ErrorText>
    </span>
  )
}

// ---------- Signing up ----------

export function StartMembershipForm({
  customers,
  plans,
  defaultDay,
  defaultCustomer,
}: {
  customers: { id: string; name: string; email: string | null }[]
  plans: {
    id: string
    name: string
    priceCents: number
    currency: string
    periodUnit: (typeof PERIOD_UNITS)[number]
    periodCount: number
    visitLimit: number | null
  }[]
  defaultDay: string
  defaultCustomer?: string
}) {
  const router = useRouter()
  const { pending, submit, errors, formError } = useModuleAction<MembershipResult>()
  const [planId, setPlanId] = useState(plans[0]?.id ?? "")
  const plan = plans.find((p) => p.id === planId)
  if (plans.length === 0)
    return (
      <EmptyState
        className="rounded-xl border"
        title="No membership plans yet."
        description="A plan is required before starting a membership."
      />
    )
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
            title: "Start this membership?",
            description: plan
              ? `${plan.name} · ${formatMoney(plan.priceCents, plan.currency)} · Starts ${str(f, "startDay")} · ${PAID_VIA_LABELS[str(f, "paidVia") as (typeof PAID_VIA)[number]]}`
              : undefined,
            confirmLabel: "Start membership",
          }))
        )
          return
        submit(
          () =>
            startMembershipAction({
              customerId: str(f, "customerId"),
              planId,
              startDay: str(f, "startDay"),
              paidVia: str(f, "paidVia") as (typeof PAID_VIA)[number],
              autoRenew: f.get("autoRenew") === "on",
            }),
          (r) => router.push(`/memberships/${r.id}`),
        )
      }}
    >
      <Choice label="Customer" name="customerId" defaultValue={defaultCustomer ?? ""}>
        <option value="" disabled>
          Choose…
        </option>
        {customers.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.email ? ` (${c.email})` : ""}
          </option>
        ))}
      </Choice>
      <p className="-mt-2 text-xs text-muted-foreground">
        New here?{" "}
        <Link href="/customers/new" className="underline">
          Add them as a customer
        </Link>{" "}
        first.
      </p>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Plan</legend>
        {plans.map((p) => (
          <label
            key={p.id}
            className={cn(
              "flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm",
              planId === p.id && "border-foreground bg-accent",
            )}
          >
            <span className="flex items-center gap-3">
              <input
                type="radio"
                name="plan"
                value={p.id}
                checked={planId === p.id}
                onChange={() => setPlanId(p.id)}
              />
              <span>
                <span className="font-medium">{p.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatVisits(p.visitLimit)}
                </span>
              </span>
            </span>
            <span className="tabular-nums">
              {formatMoney(p.priceCents, p.currency)}{" "}
              <span className="text-muted-foreground">{formatPeriod(p)}</span>
            </span>
          </label>
        ))}
        <ErrorText>{errors.planId}</ErrorText>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Starts" name="startDay" type="date" defaultValue={defaultDay} />
        <Choice
          label="Payment"
          name="paidVia"
          defaultValue="later"
          hint="Choose Collect later for partial or outstanding payments."
        >
          {PAID_VIA.map((p) => (
            <option key={p} value={p}>
              {PAID_VIA_LABELS[p]}
            </option>
          ))}
        </Choice>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="autoRenew" className="size-4" /> Renew automatically with an
        invoice when it ends
      </label>
      <ErrorText>{formError}</ErrorText>
      <FormFooter>
        <EditorCancel href="/memberships" />
        <SubmitButton className="h-auto min-h-9 max-w-full py-2 [overflow-wrap:anywhere]">
          {`Start membership${plan ? ` · ${formatMoney(plan.priceCents, plan.currency)}` : ""}`}
        </SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

// ---------- One membership ----------

export function MembershipActions({
  id,
  status,
  periodEnd,
  autoRenew,
  hasEmail,
  canManage,
  price,
}: {
  id: string
  status: "active" | "paused" | "cancelled"
  periodEnd: string
  autoRenew: boolean
  hasEmail: boolean
  canManage: boolean
  price: string
}) {
  const a = useModuleAction<MembershipResult>()
  const [renewing, setRenewing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const emailed = a.result?.ok ? a.result.emailed : undefined
  if (status === "cancelled") return null
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {status === "active" && (
          <Button onClick={() => setRenewing((v) => !v)}>Renew · {price}</Button>
        )}
        {status === "active" ? (
          <ConfirmButton
            confirmation={{
              title: "Pause this membership?",
              description: "The member cannot check in while paused.",
              confirmLabel: "Pause membership",
            }}
            variant="ghost"
            disabled={a.pending}
            onConfirm={() => a.submit(() => pauseMembershipAction(id))}
          >
            Pause
          </ConfirmButton>
        ) : (
          <ConfirmButton
            confirmation={{ title: "Resume this membership?", confirmLabel: "Resume membership" }}
            disabled={a.pending}
            onConfirm={() => a.submit(() => resumeMembershipAction(id))}
          >
            Resume
          </ConfirmButton>
        )}
        <ConfirmButton
          confirmation={{
            title: autoRenew ? "Turn off automatic renewal?" : "Turn on automatic renewal?",
            confirmLabel: autoRenew ? "Turn off renewal" : "Turn on renewal",
          }}
          variant="ghost"
          disabled={a.pending}
          onConfirm={() => a.submit(() => setAutoRenewAction(id, !autoRenew))}
        >
          Auto-renew: {autoRenew ? "on" : "off"}
        </ConfirmButton>
        {hasEmail && (
          <ConfirmButton
            confirmation={{
              title: "Email the membership card?",
              description: "The card will be sent to the member’s email address.",
              confirmLabel: "Send card",
            }}
            variant="ghost"
            disabled={a.pending}
            onConfirm={() => a.submit(() => emailCardAction(id))}
          >
            Email card link
          </ConfirmButton>
        )}
        <Button
          variant="ghost"
          disabled={a.pending}
          onClick={async () => {
            if (
              await confirm({
                title: "Replace the card?",
                description: "The old code will stop working.",
                tone: "danger",
                confirmLabel: "Replace card",
              })
            )
              a.submit(() => replaceCardAction(id))
          }}
        >
          Replace card
        </Button>
        {canManage && (
          <Button variant="danger" onClick={() => setCancelling((v) => !v)}>
            Cancel membership
          </Button>
        )}
      </div>
      {emailed === true && <p className="text-sm text-success">Card link sent.</p>}
      {emailed === false && <p className="text-sm text-danger">Couldn't send the email.</p>}
      <ErrorText>{a.formError}</ErrorText>
      {renewing && <RenewForm id={id} periodEnd={periodEnd} onDone={() => setRenewing(false)} />}
      {cancelling && <CancelForm id={id} onDone={() => setCancelling(false)} />}
    </div>
  )
}

function RenewForm({
  id,
  periodEnd,
  onDone,
}: {
  id: string
  periodEnd: string
  onDone: () => void
}) {
  const { pending, submit, errors, formError } = useModuleAction<MembershipResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="flex flex-wrap items-end gap-3 rounded-xl border p-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Renew this membership?",
            description: `Current period ends ${periodEnd}. Payment: ${PAID_VIA_LABELS[str(f, "paidVia") as (typeof PAID_VIA)[number]]}.`,
            confirmLabel: "Renew membership",
          }))
        )
          return
        submit(
          () =>
            renewMembershipAction(id, {
              paidVia: str(f, "paidVia") as (typeof PAID_VIA)[number],
              expectedPeriodEnd: periodEnd,
            }),
          onDone,
        )
      }}
    >
      <Choice
        label="Payment"
        name="paidVia"
        defaultValue="later"
        hint="Choose Collect later for partial or outstanding payments."
        className="min-w-48"
      >
        {PAID_VIA.map((p) => (
          <option key={p} value={p}>
            {PAID_VIA_LABELS[p]}
          </option>
        ))}
      </Choice>
      <SubmitButton pendingLabel="Renewing…">Confirm renewal</SubmitButton>
      <div className="w-full">
        <ErrorText>{formError ?? errors.expectedPeriodEnd}</ErrorText>
      </div>
    </ActionForm>
  )
}

function CancelForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { pending, submit, errors, formError } = useModuleAction<MembershipResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="flex flex-wrap items-end gap-3 rounded-xl border border-danger/40 p-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Cancel this membership?",
            description: str(f, "reason"),
            cancelLabel: "Keep membership",
            confirmLabel: "Cancel membership",
            tone: "danger",
          }))
        )
          return
        submit(() => cancelMembershipAction(id, str(f, "reason")), onDone)
      }}
    >
      <Input
        label="Why is it cancelled?"
        placeholder="Reason for cancellation"
        name="reason"
        maxLength={300}
        className="min-w-64 flex-1"
      />
      <SubmitButton pendingLabel="Cancelling…" variant="danger">
        Cancel for good
      </SubmitButton>
      <div className="w-full">
        <ErrorText>{formError}</ErrorText>
      </div>
    </ActionForm>
  )
}

export function CheckInHereButton({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [result, setResult] = useState<CheckInResult | null>(null)
  return (
    <span className="inline-grid gap-1">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await checkInAction({ membershipId: id })
            setResult(r)
            if (r.ok) router.refresh()
          })
        }
      >
        Check in now
      </Button>
      {result && (
        <span className={cn("text-sm", result.ok ? "text-success" : "text-danger")}>
          {result.ok ? "Checked in" : result.reason}
        </span>
      )}
    </span>
  )
}

// ---------- Plans and settings ----------

type PlanRow = {
  id: string
  name: string
  description: string | null
  priceCents: number
  currency: string
  periodUnit: (typeof PERIOD_UNITS)[number]
  periodCount: number
  visitLimit: number | null
  tillDiscountBp: number
  status: string
  members: number
}

export function PlanForm({ plan, onDone }: { plan?: PlanRow; onDone?: () => void }) {
  const { pending, submit, errors, formError } = useModuleAction<MembershipResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="@container grid min-w-0 gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        submit(
          () =>
            savePlanAction(plan?.id ?? null, {
              name: str(f, "name"),
              description: str(f, "description"),
              price: str(f, "price"),
              currency: str(f, "currency") as (typeof CURRENCIES)[number],
              periodUnit: str(f, "periodUnit") as (typeof PERIOD_UNITS)[number],
              periodCount: str(f, "periodCount"),
              visitLimit: str(f, "visitLimit"),
              tillDiscount: str(f, "tillDiscount"),
            }),
          () => {
            if (!plan) form.reset()
            onDone?.()
          },
        )
      }}
    >
      <div className="grid min-w-0 gap-4 @[30rem]:grid-cols-2">
        <Input
          label="Plan name"
          placeholder="e.g. Monthly pass"
          name="name"
          defaultValue={plan?.name}
          maxLength={80}
        />
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <Input
            label="Price"
            name="price"
            inputMode="decimal"
            defaultValue={plan ? (plan.priceCents / 100).toFixed(2) : ""}
          />
          <Choice label="Currency" name="currency" defaultValue={plan?.currency ?? "USD"}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
        </div>
      </div>
      <div className="grid min-w-0 gap-4 @[34rem]:grid-cols-3">
        <div className="grid grid-cols-[5rem_1fr] gap-2">
          <Input
            label="Every"
            placeholder="1"
            name="periodCount"
            inputMode="numeric"
            defaultValue={String(plan?.periodCount ?? 1)}
          />
          <Choice label="Period" name="periodUnit" defaultValue={plan?.periodUnit ?? "month"}>
            {PERIOD_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}(s)
              </option>
            ))}
          </Choice>
        </div>
        <Input
          label="Visits per period"
          name="visitLimit"
          inputMode="numeric"
          placeholder="Blank = unlimited"
          defaultValue={plan?.visitLimit ? String(plan.visitLimit) : ""}
        />
        <Input
          label="Till discount (%)"
          name="tillDiscount"
          inputMode="decimal"
          placeholder="Blank = none"
          hint="Members get this off at the point of sale"
          defaultValue={plan?.tillDiscountBp ? String(plan.tillDiscountBp / 100) : ""}
        />
      </div>
      <Input
        label="Description"
        placeholder="Benefits included in this plan"
        name="description"
        maxLength={500}
        defaultValue={plan?.description ?? ""}
      />
      {plan && (
        <p className="col-span-full text-xs text-muted-foreground">
          Price changes apply from each member's next renewal.
        </p>
      )}
      <FormFooter error={formError}>
        {plan && onDone && <CancelButton onClick={onDone} />}
        <SubmitButton>{plan ? "Save plan" : "Add plan"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}

export function PlanRowItem({ plan }: { plan: PlanRow }) {
  const [editing, setEditing] = useState(false)
  const { pending, submit, formError } = useModuleAction<MembershipResult>()
  if (editing)
    return (
      <li className="py-4">
        <PlanForm plan={plan} onDone={() => setEditing(false)} />
      </li>
    )
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
      <span className={cn(plan.status === "archived" && "text-muted-foreground")}>
        <span className="font-medium">{plan.name}</span>
        {plan.status === "archived" && " (archived)"} ·{" "}
        {formatMoney(plan.priceCents, plan.currency)} {formatPeriod(plan)} ·{" "}
        {formatVisits(plan.visitLimit)}
        {plan.tillDiscountBp > 0 && ` · ${plan.tillDiscountBp / 100}% off at the till`}
        <span className="block text-xs text-muted-foreground">
          {plan.members} {plan.members === 1 ? "member" : "members"}
        </span>
      </span>
      <span className="flex gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <ConfirmButton
          confirmation={{
            title: `${plan.status === "active" ? "Archive" : "Restore"} ${plan.name}?`,
            confirmLabel: plan.status === "active" ? "Archive" : "Restore",
            tone: plan.status === "active" ? "danger" : "default",
          }}
          variant="ghost"
          size="sm"
          disabled={pending}
          onConfirm={() => submit(() => setPlanStatusAction(plan.id, plan.status === "active"))}
        >
          {plan.status === "active" ? "Archive" : "Restore"}
        </ConfirmButton>
      </span>
      <ErrorText>{formError}</ErrorText>
    </li>
  )
}

export function MembershipSettingsForm({
  initial,
}: {
  initial: { timeZone: string; checkInCooldownMinutes: number; reminderDays: number }
}) {
  const { pending, submit, errors, formError, result } = useModuleAction<MembershipResult>()
  return (
    <ActionForm
      pending={pending}
      errors={errors}
      noValidate
      className="grid min-w-0 gap-4 sm:grid-cols-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Update membership settings?",
            confirmLabel: "Save settings",
          }))
        )
          return
        submit(() =>
          saveMembershipSettingsAction({
            timeZone: str(f, "timeZone"),
            checkInCooldownMinutes: str(f, "cooldown"),
            reminderDays: str(f, "reminderDays"),
          }),
        )
      }}
    >
      <Input
        label="Time zone"
        placeholder="Asia/Manila"
        name="timeZone"
        defaultValue={initial.timeZone}
      />
      <Input
        label="Scan delay (minutes)"
        placeholder="5"
        hint="Ignore repeat scans for this long."
        name="cooldown"
        inputMode="numeric"
        defaultValue={String(initial.checkInCooldownMinutes)}
        error={errors.checkInCooldownMinutes}
      />
      <Input
        label="Renewal reminder"
        placeholder="7"
        name="reminderDays"
        inputMode="numeric"
        defaultValue={String(initial.reminderDays)}
        hint="Days before renewal. Use 0 to turn it off."
      />
      <FormFooter saved={result?.ok} error={formError}>
        <SubmitButton>Save settings</SubmitButton>
      </FormFooter>
    </ActionForm>
  )
}
