"use client"

import type { Features, ModuleKey } from "@templates/features/definitions"
import { Button } from "@templates/ui/button"
import { ErrorText } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { type ReactNode, useState, useTransition } from "react"

import { setFeaturesAction } from "@/app/actions/features"

import { Choice, Input } from "./fields"

function Toggle({
  name,
  defaultChecked,
  title,
  description,
}: {
  name: string
  defaultChecked: boolean
  title: string
  description: ReactNode
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary/40 has-[:checked]:bg-primary/5">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 size-4 accent-[var(--color-primary)]"
      />
      <span className="grid gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground">{description}</span>
      </span>
    </label>
  )
}

/** Every switch and option on one form; saving sends the whole set. */
export function FeaturesForm({
  initial,
  modules,
  currencies,
}: {
  initial: Features
  modules: { key: ModuleKey; title: string; description: string }[]
  currencies: string[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [state, setState] = useState<{ ok: boolean; error?: string } | null>(null)
  return (
    <form
      className="grid gap-8"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const on = (k: string) => f.get(k) === "on"
        const patch = {
          business: {
            currency: String(f.get("currency") ?? ""),
            timeZone: String(f.get("timeZone") ?? "").trim(),
          },
          modules: Object.fromEntries(modules.map((m) => [m.key, on(`module.${m.key}`)])),
          approvals: { enabled: on("approvals.enabled"), allowSelfApproval: on("approvals.self") },
          automation: { wonDealCreatesOrder: on("automation.dealOrder") },
        }
        start(async () => {
          const r = await setFeaturesAction(patch)
          setState(r.ok ? { ok: true } : { ok: false, error: r.error })
          if (r.ok) router.refresh()
        })
      }}
    >
      <section className="grid gap-3">
        <div>
          <h2 className="font-semibold">Business</h2>
          <p className="text-sm text-muted-foreground">
            Where new modules start. Modules with their own settings keep them.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice label="Currency" name="currency" defaultValue={initial.business.currency}>
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
          <Input
            label="Time zone"
            name="timeZone"
            defaultValue={initial.business.timeZone}
            hint="e.g. Asia/Manila, Europe/London"
            maxLength={64}
          />
        </div>
      </section>

      <section className="grid gap-3">
        <div>
          <h2 className="font-semibold">Modules</h2>
          <p className="text-sm text-muted-foreground">
            Turn off what this business doesn&apos;t do. Nothing is deleted; turning a module back
            on brings everything back.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {modules.map((m) => (
            <Toggle
              key={m.key}
              name={`module.${m.key}`}
              defaultChecked={initial.modules[m.key]}
              title={m.title}
              description={m.description}
            />
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <div>
          <h2 className="font-semibold">Approvals</h2>
          <p className="text-sm text-muted-foreground">
            Who signs off is set in{" "}
            <a href="/settings/approvals" className="underline underline-offset-2">
              approval rules
            </a>
            . With no matching rule, things go straight through.
          </p>
        </div>
        <div className="grid gap-2">
          <Toggle
            name="approvals.enabled"
            defaultChecked={initial.approvals.enabled}
            title="Use approvals"
            description="Off: everything is approved as soon as it's submitted, whatever the rules say."
          />
          <Toggle
            name="approvals.self"
            defaultChecked={initial.approvals.allowSelfApproval}
            title="Let people approve their own requests"
            description="Off: an approver who submitted something can't approve it; someone else (or an owner) does. A business with one owner can always approve its own."
          />
        </div>
      </section>

      <section className="grid gap-3">
        <div>
          <h2 className="font-semibold">Automation</h2>
          <p className="text-sm text-muted-foreground">
            What happens by itself when something happens elsewhere. Every run is in the{" "}
            <a href="/settings/events" className="underline underline-offset-2">
              event log
            </a>
            .
          </p>
        </div>
        <Toggle
          name="automation.dealOrder"
          defaultChecked={initial.automation.wonDealCreatesOrder}
          title="A won deal becomes a draft order"
          description="Needs the Orders module. One order per deal."
        />
      </section>

      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {state?.ok && <span className="text-sm text-success">Saved</span>}
        <ErrorText>{state?.ok === false ? state.error : null}</ErrorText>
      </div>
    </form>
  )
}
