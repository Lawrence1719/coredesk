"use client"

import {
  BUSINESS_PRESETS,
  integrationEnabled,
  MODULE_INTEGRATIONS,
  MODULE_LABELS,
  type ModuleKey,
  POS_STOCK,
  planModules,
} from "@templates/core/modules"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { ConfirmButton } from "@templates/ui/confirm"
import { Choice, ErrorText } from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import { ArrowLeft, ArrowRight, Check, Package, Search } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import { applyModulesAction, reviewModulesAction } from "@/app/actions/features"
import { nav } from "@/config/nav"

const connections = {
  "pos.stock": POS_STOCK.label,
  "pos.customers": "Customer lookup at checkout",
  "pos.memberDiscounts": "Member discounts at checkout",
  "pos.clockIn": "Staff clock-in at the till",
  "inventory.reorders": "Low-stock tasks",
  "invoicing.collections": "Collection tasks",
  "memberships.renewalInvoices": "Membership renewal invoices",
  "crm.orders": "Orders from deals",
  "inventory.purchasing": "Purchasing for stock",
  "inventory.production": "Production stock movements",
  "orders.production": "Work orders from sales",
} satisfies Record<keyof typeof MODULE_INTEGRATIONS, string>
const pages = nav.flatMap((group) => group.items)
function names(keys: ModuleKey[]) {
  return keys.map((k) => MODULE_LABELS[k].title).join(", ")
}

type Props = { owner: boolean; orgId: string; available: ModuleKey[]; before: ModuleKey[] }
export function ModuleInstaller({ owner, orgId, available, before }: Props) {
  const router = useRouter()
  const top = useRef<HTMLHeadingElement>(null)
  const [selected, setSelected] = useState(before)
  const [query, setQuery] = useState("")
  const [review, setReview] = useState<string[] | null>(null)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const presets = BUSINESS_PRESETS.filter((p) => p.modules.every((k) => available.includes(k)))
  const preset = presets.find(
    (p) => p.modules.length === selected.length && p.modules.every((k) => selected.includes(k)),
  )
  const enabled = selected.filter((k) => !before.includes(k))
  const disabled = before.filter((k) => !selected.includes(k))
  const changed = enabled.length + disabled.length
  const was = planModules(before).modules
  const next = planModules(selected).modules
  const integrations = Object.keys(MODULE_INTEGRATIONS) as (keyof typeof connections)[]
  const gained = integrations.filter(
    (k) => !integrationEnabled(was, k) && integrationEnabled(next, k),
  )
  const lost = integrations.filter(
    (k) => integrationEnabled(was, k) && !integrationEnabled(next, k),
  )
  const visible = [...before, ...available.filter((k) => !before.includes(k))].filter((k) => {
    const { title, description } = MODULE_LABELS[k]
    const keywords = pages.filter((p) => p.feature === k).flatMap((p) => p.keywords ?? [])
    return [k, title, description, ...keywords]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  })
  function choose(keys: readonly ModuleKey[]) {
    setSelected(available.filter((k) => keys.includes(k)))
    setSaved(false)
    setError("")
  }
  function showStep(blockers: string[] | null) {
    setReview(blockers)
    setError("")
    top.current?.focus()
    window.scrollTo({ top: 0 })
  }
  function submit(apply: boolean) {
    start(async () => {
      setError("")
      try {
        const action = apply ? applyModulesAction : reviewModulesAction
        const result = await action({ orgId, available, before, selected })
        if (!result.ok) {
          setError(result.error)
          return
        }
        if (apply) {
          setSaved(true)
          setQuery("")
          router.refresh()
          showStep(null)
        } else showStep(result.blockers)
      } catch {
        setError("Could not confirm the change. Reload Modules to check the saved selection.")
      }
    })
  }
  if (!available.length)
    return (
      <EmptyState
        className="rounded-xl border"
        title="No business modules are installed on this host."
      />
    )
  return (
    <div className="grid min-w-0 gap-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 tabIndex={-1} ref={top} className="text-base font-semibold outline-none">
          {review ? "Review changes" : "Choose modules"}
        </h2>
        <span className="text-muted-foreground tabular-nums" aria-live="polite">
          {selected.length} of {available.length} selected
        </span>
      </div>
      {saved && !changed && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg bg-success/10 p-3 text-success"
        >
          <Check size={17} />
          Modules updated. Your records and permissions are unchanged.
        </p>
      )}
      {review ? (
        <>
          <Card className="grid gap-5 p-5">
            {selected.length > 0 && enabled.length !== selected.length && (
              <div>
                <h3 className="font-semibold">Keep on ({selected.length - enabled.length})</h3>
                <p className="mt-1 leading-relaxed">
                  {names(selected.filter((k) => before.includes(k)))}
                </p>
              </div>
            )}
            {enabled.length > 0 && (
              <div>
                <h3 className="font-semibold">Turn on ({enabled.length})</h3>
                <p className="mt-1 leading-relaxed">{names(enabled)}</p>
              </div>
            )}
            {disabled.length > 0 && (
              <div>
                <h3 className="font-semibold">Turn off ({disabled.length})</h3>
                <p className="mt-1 leading-relaxed">{names(disabled)}</p>
              </div>
            )}
            {gained.length > 0 && (
              <div>
                <h3 className="font-semibold">Connections available after setup</h3>
                <p className="mt-1 text-muted-foreground">
                  {gained.map((k) => connections[k]).join(" · ")}
                </p>
              </div>
            )}
            {lost.length > 0 && (
              <div>
                <h3 className="font-semibold">Connections that will stop</h3>
                <p className="mt-1 leading-relaxed text-muted-foreground">
                  {lost.map((k) => connections[k]).join(" · ")}
                </p>
              </div>
            )}
            {gained.includes("pos.stock") && <p>{POS_STOCK.whenEnabled}</p>}
            {lost.includes("pos.stock") && next.pos && <p>{POS_STOCK.withoutInventory}</p>}
            <div className="border-t pt-4 text-muted-foreground">
              {!selected.length && "Only shared tools will remain. "}Turning a module off hides it
              for everyone in this business. Its records, roles and rules stay in place.
            </div>
          </Card>
          {review.length > 0 && (
            <div
              role="alert"
              className="grid gap-1 rounded-lg border border-warning/50 bg-warning/10 p-4"
            >
              <h3 className="font-semibold">Before you apply</h3>
              {review.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice
              label="Business preset"
              value={preset?.id ?? ""}
              disabled={pending}
              onChange={(e) => {
                const p = presets.find((p) => p.id === e.target.value)
                if (p) {
                  choose(p.modules)
                  setQuery("")
                }
              }}
            >
              <option value="" disabled>
                Custom selection
              </option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Choice>
            <label className="grid gap-1.5 font-medium">
              Find a module
              <span className="flex h-9 items-center gap-2 rounded-md border px-3 focus-within:ring-2 focus-within:ring-ring">
                <Search size={16} className="shrink-0 text-muted-foreground" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent font-normal outline-none"
                  placeholder="Search by name or task"
                />
              </span>
            </label>
          </div>
          <div className="divide-y rounded-xl border">
            {visible.map((k) => {
              const Icon = pages.find((p) => p.feature === k)?.icon ?? Package
              const { title, description } = MODULE_LABELS[k]
              const active = selected.includes(k)
              return (
                <label
                  key={k}
                  className="flex cursor-pointer items-center gap-3 px-4 py-3.5 first:rounded-t-xl last:rounded-b-xl hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
                >
                  <Icon
                    size={19}
                    aria-hidden
                    className={active ? "shrink-0 text-primary" : "shrink-0 text-muted-foreground"}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{title}</span>
                    <span className="block text-muted-foreground">{description}</span>
                  </span>
                  {before.includes(k) !== active && (
                    <span className="text-xs font-medium text-primary">
                      {active ? "Turn on" : "Turn off"}
                    </span>
                  )}
                  <input
                    type="checkbox"
                    aria-label={title}
                    className="size-4 shrink-0 accent-[var(--color-primary)]"
                    checked={active}
                    disabled={pending}
                    onChange={() =>
                      choose(active ? selected.filter((id) => id !== k) : [...selected, k])
                    }
                  />
                </label>
              )
            })}
            {!visible.length && (
              <EmptyState
                title="No modules match this search."
                actions={
                  <Button size="sm" type="button" variant="ghost" onClick={() => setQuery("")}>
                    Clear search
                  </Button>
                }
              />
            )}
          </div>
        </>
      )}
      <div className="sticky bottom-0 z-10 grid gap-2 border-t bg-background py-3">
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {review ? (
            <Button variant="ghost" disabled={pending} onClick={() => showStep(null)}>
              <ArrowLeft />
              Edit selection
            </Button>
          ) : (
            <Button
              variant="quiet"
              disabled={pending || !changed}
              onClick={() => {
                choose(before)
                setQuery("")
              }}
            >
              Reset
            </Button>
          )}
          {!review && (
            <span className="hidden flex-1 text-muted-foreground sm:block">
              {changed
                ? `${enabled.length} to turn on · ${disabled.length} to turn off`
                : "No unsaved changes"}
            </span>
          )}
          {!review && !changed ? (
            <div className="flex items-center gap-3">
              {owner && selected.length > 0 && (
                <Link className="font-medium hover:underline" href="/dashboard">
                  Go to Desk
                </Link>
              )}
              <Link
                href={owner && selected.length > 0 ? "/settings/setup" : "/dashboard"}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 font-medium text-primary-foreground hover:opacity-90"
              >
                {owner && selected.length > 0 ? "Continue to setup" : "Go to Desk"}{" "}
                <ArrowRight size={16} />
              </Link>
            </div>
          ) : review && review.length === 0 ? (
            <ConfirmButton
              confirmation={{
                title: "Apply module changes?",
                description: "This changes which workspaces and tools are available to your team.",
                confirmLabel: "Apply changes",
              }}
              disabled={pending}
              onConfirm={() => submit(true)}
            >
              {pending ? "Applying…" : "Apply changes"}
            </ConfirmButton>
          ) : (
            <Button disabled={pending || !changed} onClick={() => submit(false)}>
              {pending ? "Checking…" : review ? "Check again" : "Review changes"}
              <ArrowRight />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
