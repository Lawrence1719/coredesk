"use client"

import { CURRENCIES } from "@templates/core"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { ActionForm, Choice, ErrorText, Input, SubmitButton } from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import { ArrowRight, Check, CircleCheck, ExternalLink, RotateCw } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import { saveSetupAction } from "@/app/actions/business-setup"
import type { SetupData, SetupStep } from "@/lib/business-setup"
import { AddressEditor } from "./address-fields"
import { CustomFields } from "./custom-fields"

const primary =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"

type Errors = Record<string, string>
function SetupFields({ data, step, errors }: { data: SetupData; step: SetupStep; errors: Errors }) {
  switch (step.id) {
    case "business":
      return (
        <>
          <Choice label="Currency" name="currency" defaultValue={data.business.currency}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
          <Input
            label="Time zone"
            placeholder="Asia/Manila"
            name="timeZone"
            hint="For example, Asia/Manila or Europe/London"
            required
            maxLength={64}
            defaultValue={data.business.timeZone}
          />
          {data.till && (
            <p className="text-sm text-muted-foreground">
              Your existing till keeps {data.till.currency} and {data.till.timeZone}. Change these
              in{" "}
              <Link href="/pos/setup" className="underline underline-offset-2">
                POS setup
              </Link>
              .
            </p>
          )}
        </>
      )
    case "location":
      return (
        <>
          <Input
            name="name"
            label="Location name"
            placeholder="Main warehouse"
            maxLength={80}
            required
            error={errors.name}
          />
          <AddressEditor error={errors.addressBook ?? errors.address} />
        </>
      )
    case "register":
      return (
        <>
          <Input
            name="name"
            label="Register name"
            maxLength={60}
            placeholder="Front counter"
            required
            error={errors.name}
          />
          {data.inventory && (
            <Choice
              name="locationId"
              label="Sells stock from"
              defaultValue={data.locations.length === 1 ? data.locations[0]?.id : ""}
              error={errors.locationId}
            >
              <option value="" disabled>
                Choose a location
              </option>
              {data.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Choice>
          )}
        </>
      )
    case "item":
    case "product":
      return (
        <>
          <Input
            placeholder={step.id === "item" ? "e.g. Gift wrapping" : "e.g. Coffee beans"}
            name="name"
            label={step.id === "item" ? "Item name" : "Product name"}
            maxLength={120}
            required
            error={errors.name}
          />
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Input
              label="SKU"
              placeholder="Automatic on save"
              name="sku"
              hint="Leave blank or enter an existing SKU."
              maxLength={40}
              error={errors.sku}
            />
            <Input
              label="Unit"
              placeholder="e.g. each"
              name="unit"
              defaultValue={step.id === "item" ? "each" : "pcs"}
              maxLength={12}
              required
              error={errors.unit}
            />
            <Input
              label={`Selling price (${data.currency})`}
              name="price"
              inputMode="decimal"
              required
              error={errors.price}
            />
            {step.id === "product" ? (
              <Input
                label={`Unit cost (${data.currency})`}
                name="cost"
                inputMode="decimal"
                defaultValue="0"
                error={errors.cost}
              />
            ) : (
              <Choice name="kind" label="Item type" defaultValue="service">
                <option value="service">Service</option>
                <option value="good">Untracked good</option>
              </Choice>
            )}
          </div>
          {step.id === "product" && data.productFields && (
            <CustomFields data={data.productFields} errors={errors} />
          )}
          {step.id === "item" && data.itemFields && (
            <CustomFields data={data.itemFields} errors={errors} />
          )}
        </>
      )
    default:
      return null
  }
}

export function SetupWizard({ data }: { data: SetupData }) {
  const { steps } = data
  const router = useRouter()
  const [chosen, setChosen] = useState<string>()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState("")
  const [errors, setErrors] = useState<Errors>({})
  const requestId = useRef<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const done = steps.filter((s) => s.complete).length
  const first = steps.find((s) => !s.complete)
  const active = steps.find((s) => s.id === chosen) ?? first
  const index = steps.findIndex((s) => s === active)
  const next = [...steps.slice(index + 1), ...steps.slice(0, index)].find((s) => !s.complete)
  function show(id?: string) {
    setChosen(id)
    setMessage("")
    setErrors({})
    heading.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }
  function submit(step: SetupStep, values: Record<string, string>, reopen = false) {
    setMessage("")
    setErrors({})
    start(async () => {
      try {
        const result = await saveSetupAction({
          orgId: data.orgId,
          step: step.id,
          requestId: (requestId.current ??= crypto.randomUUID()),
          version: data.version,
          schemaVersion:
            step.id === "product"
              ? data.productFields?.schemaVersion
              : step.id === "item"
                ? data.itemFields?.schemaVersion
                : undefined,
          values:
            step.id === "item" || step.id === "product"
              ? { ...values, currency: data.currency }
              : values,
          reopen,
        })
        if (!result.ok) {
          setMessage(result.error)
          setErrors(result.fieldErrors ?? {})
          return
        }
        requestId.current = null
        show(reopen ? step.id : undefined)
      } catch {
        setMessage(
          "Could not confirm the save. Reload setup to check your progress before trying again.",
        )
      }
    })
  }
  if (!steps.length)
    return (
      <Card className="p-0">
        <EmptyState
          title={<h2>No business modules selected</h2>}
          description="Choose the tools you need to start your setup guide."
          actions={
            <Link href="/settings/modules" className={primary}>
              Choose modules <ArrowRight size={16} />
            </Link>
          }
        />
      </Card>
    )
  const blocked = active?.id === "register" && data.inventory && !data.locations.length
  const review =
    active && !["business", "product", "item", "location", "register"].includes(active.id)
  return (
    <div className="grid min-w-0 gap-4 text-sm">
      <Card className="min-w-0 overflow-hidden p-0">
        <div className="grid gap-3 border-b p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 ref={heading} tabIndex={-1} className="font-semibold outline-none">
              Setup progress
            </h2>
            <span className="text-muted-foreground tabular-nums" role="status">
              {done} of {steps.length} complete
            </span>
          </div>
          <div className="flex h-1.5 gap-1" aria-hidden>
            {steps.map((s) => (
              <span
                key={s.id}
                className={cn(
                  "flex-1 rounded-full bg-muted",
                  s.complete && "bg-blue-600 dark:bg-blue-400",
                )}
              />
            ))}
          </div>
        </div>
        <div className="grid min-w-0 md:grid-cols-[13.75rem_minmax(0,1fr)]">
          <nav
            aria-label="Setup steps"
            className="hidden max-h-[34rem] space-y-1 overflow-y-auto border-r bg-muted/25 p-3 md:block"
          >
            {steps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                disabled={pending}
                aria-current={active === s ? "step" : undefined}
                onClick={() => show(s.id)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md p-2.5 text-left font-medium hover:bg-accent",
                  active === s &&
                    "bg-blue-100/70 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
                )}
              >
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular-nums",
                    s.complete
                      ? "border-transparent bg-success/10 text-success"
                      : active === s
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "bg-background text-muted-foreground",
                  )}
                >
                  {s.complete ? (
                    <>
                      <Check size={15} />
                      <span className="sr-only">Completed</span>
                    </>
                  ) : (
                    i + 1
                  )}
                </span>
                {s.title}
              </button>
            ))}
          </nav>
          <div className="grid min-w-0 gap-5 self-start p-5 sm:p-7">
            <div className="md:hidden">
              <Choice
                label="Setup step"
                disabled={pending}
                value={active?.id ?? ""}
                onChange={(e) => show(e.target.value)}
              >
                {!first && <option value="">Summary</option>}
                {steps.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    {i + 1}. {s.title}
                    {s.complete ? " · Done" : ""}
                  </option>
                ))}
              </Choice>
            </div>
            {active ? (
              <ActionForm
                pending={pending}
                errors={errors}
                key={active.id + data.currency}
                className="grid min-w-0 gap-5"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget)
                  const values: Record<string, string> = {}
                  for (const [k, v] of form) if (typeof v === "string") values[k] = v.trim()
                  submit(active, values)
                }}
              >
                <div aria-live="polite">
                  <h3 className="text-xl font-semibold tracking-tight">{active.title}</h3>
                  <p className="mt-1.5 max-w-prose leading-relaxed text-muted-foreground">
                    {active.instructions}
                  </p>
                </div>
                {blocked ? (
                  <Button
                    type="button"
                    className="justify-self-start"
                    onClick={() => show("location")}
                  >
                    Add a stock location first
                  </Button>
                ) : active.record ? (
                  <p className="flex items-center gap-2 break-words font-medium">
                    <CircleCheck size={18} className="shrink-0 text-success" />
                    {active.record}
                  </p>
                ) : (
                  <SetupFields data={data} step={active} errors={errors} />
                )}
                {active.links.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {active.links.map((l) => (
                      <a
                        key={l.href}
                        href={l.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-2 font-medium hover:bg-accent"
                      >
                        {l.label}
                        <ExternalLink size={14} />
                        <span className="sr-only"> (new tab)</span>
                      </a>
                    ))}
                  </div>
                )}
                {review && (
                  <p className="text-muted-foreground">
                    These links open in a new tab. Mark this step reviewed when the settings work
                    for your team.
                  </p>
                )}
                <ErrorText>{message}</ErrorText>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                  {next ? (
                    <Button
                      type="button"
                      disabled={pending}
                      variant="quiet"
                      onClick={() => show(next.id)}
                    >
                      {active.complete ? "Next unfinished step" : "Do later"}
                    </Button>
                  ) : (
                    <Link className="font-medium hover:underline" href="/dashboard">
                      Go to Desk
                    </Link>
                  )}
                  {active.record || blocked ? (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => start(() => router.refresh())}
                    >
                      <RotateCw />
                      Refresh
                    </Button>
                  ) : review && active.complete ? (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => submit(active, {}, true)}
                    >
                      Reopen step
                    </Button>
                  ) : (
                    <SubmitButton>
                      {pending ? "Saving…" : review ? "Mark reviewed" : "Save and continue"}
                      <ArrowRight />
                    </SubmitButton>
                  )}
                </div>
              </ActionForm>
            ) : (
              <div className="grid justify-items-start gap-4 py-2" role="status">
                <CircleCheck className="text-success" size={32} />
                <h3 className="text-xl font-semibold tracking-tight">Setup guide complete</h3>
                <p className="max-w-prose leading-relaxed text-muted-foreground">
                  Your settings and reviews are saved. Revisit any step to check the details.
                </p>
                {data.inventory && (
                  <p>
                    Receive your opening stock in Inventory. Adding a product didn’t change its
                    quantity.
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  {data.inventory && (
                    <Link className={primary} href="/inventory">
                      Open Inventory
                    </Link>
                  )}
                  {data.pos && (
                    <Link className={primary} href="/pos">
                      Open POS
                    </Link>
                  )}
                  <Link className="flex items-center font-medium hover:underline" href="/dashboard">
                    Go to Desk <ArrowRight size={16} />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>
      {first && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
          <button
            type="button"
            className="flex items-center gap-1.5 hover:underline"
            disabled={pending}
            onClick={() => start(() => router.refresh())}
          >
            <RotateCw size={14} />
            Check progress
          </button>
          <Link href="/dashboard" className="font-medium hover:underline">
            Finish later
          </Link>
        </div>
      )}
    </div>
  )
}
