"use client"
import { MODULE_LABELS } from "@templates/core/modules"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { confirm } from "@templates/ui/confirm"
import { ActionForm, Choice, Field, SubmitButton } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { Sparkles } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { configureAIAction } from "@/app/actions/ai"
import type { AiPanel } from "@/lib/ai/settings"

const usd = (cents: number) => "$" + (cents / 100).toFixed(2)
const date = (at: Date) => at.toISOString().slice(0, 16).replace("T", " ") + " UTC"
function Checks({
  title,
  name,
  items,
  selected,
}: {
  title: string
  name: string
  items: { name: string; label: string }[]
  selected: string[]
}) {
  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-2 font-medium">{title}</legend>
      <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
        {items.map((item) => (
          <label className="flex items-center gap-2 [overflow-wrap:anywhere]" key={item.name}>
            <input
              type="checkbox"
              name={name}
              value={item.name}
              defaultChecked={selected.includes(item.name)}
              disabled={item.name === "owner"}
              className="size-4 shrink-0 accent-primary"
            />
            {item.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
export function AISettings({ data }: { data: AiPanel }) {
  const { config, providers, roles, modules, month, history, brief } = data
  const active = providers.find((p) => p.ref === config?.provider)
  const [provider, setProvider] = useState(active?.ref ?? providers[0]?.ref ?? "")
  const selected = providers.find((p) => p.ref === provider)
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  async function save(form: FormData | null) {
    const enabled = !!form
    const input = {
      revision: config?.revision ?? null,
      enabled,
      provider: enabled ? provider : (config?.provider ?? ""),
      roles: ["owner", ...(form?.getAll("roles") ?? [])],
      modules: form?.getAll("modules") ?? [],
      requestLimit: Number(form?.get("limit") ?? 100),
      budgetCents: Math.round(Number(form?.get("budget") ?? 5) * 100),
      schedule: form?.get("schedule") ?? "off",
    }
    if (
      !(await confirm({
        title: enabled ? "Allow AI for this business?" : "Turn off CoreDesk AI?",
        description: enabled
          ? "Questions and selected business metrics will go to " +
            selected?.kind +
            " (" +
            selected?.model +
            "). Review the access and limits before saving."
          : "Stop new requests and scheduled briefs for everyone. Usage history will remain.",
        confirmLabel: enabled ? "Save and enable" : "Turn off",
      }))
    )
      return
    start(async () => {
      setError("")
      const r = await configureAIAction(data.orgId, input)
      if (!r.ok) {
        setError(r.error)
        return
      }
      toast.success(enabled ? "AI settings saved" : "CoreDesk AI turned off")
      router.refresh()
    })
  }
  return (
    <div className="grid min-w-0 gap-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Sparkles className="size-4" />
            CoreDesk AI{" "}
            <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
              {!config?.enabled ? "Off" : active ? "On" : "Unavailable"}
            </span>
          </h2>
          <p className="mt-1 text-muted-foreground">
            Ask about business activity, compare periods and prepare drafts.
          </p>
        </div>
        {config?.enabled && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => save(null)}>
            Turn off AI
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {brief && (
        <Card className="space-y-2 p-4">
          <h3 className="font-semibold">Your latest brief</h3>
          <p className="text-xs text-muted-foreground">{date(brief.at)} · Verify before acting</p>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{brief.text}</p>
        </Card>
      )}
      {(!providers.length || (config?.enabled && !active)) && (
        <Card className="grid min-w-0 gap-2 p-5">
          <h3 className="font-semibold">
            {config?.enabled ? "Provider unavailable" : "Set up a provider"}
          </h3>
          <p className="max-w-prose text-muted-foreground">
            Ask your server administrator to add this business’s OpenAI or Anthropic key to{" "}
            <code className="break-all">COREDESK_AI_PROVIDERS</code>. Keep keys off this page. No
            questions or business data are sent until you enable AI.
          </p>
          <p className="text-xs">
            Business ID · <code className="break-all select-all">{data.orgId}</code>
          </p>
        </Card>
      )}
      {providers.length > 0 && (
        <ActionForm
          pending={pending}
          className="grid min-w-0 gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void save(new FormData(e.currentTarget))
          }}
        >
          <Card className="grid min-w-0 gap-5 p-5">
            <Choice
              label="Provider and model"
              name="provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              {providers.map((p) => (
                <option key={p.ref} value={p.ref}>
                  {p.kind === "openai" ? "OpenAI" : "Anthropic"} · {p.model} · {p.id}
                </option>
              ))}
            </Choice>
            <p className="max-w-prose text-muted-foreground">
              Only questions and numeric summaries from authorized pages are shared. AI can’t open
              files, approve requests or change records. Drafts need human review.
            </p>
            <Checks
              title="Who can ask"
              name="roles"
              items={roles}
              selected={config?.roles.length ? config.roles : ["owner"]}
            />
            {modules.length ? (
              <Checks
                title="Available modules"
                name="modules"
                items={modules.map((name) => ({ name, label: MODULE_LABELS[name].title }))}
                selected={config?.modules ?? []}
              />
            ) : (
              <p>Enable a business module first.</p>
            )}
          </Card>
          <Card className="grid min-w-0 gap-4 p-5">
            <h3 className="font-semibold">Monthly limits</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                type="number"
                label="Requests"
                name="limit"
                required
                min={1}
                max={100000}
                defaultValue={config?.requestLimit ?? 100}
              />
              <Field
                type="number"
                label="Budget (USD)"
                name="budget"
                required
                min={0.01}
                step="0.01"
                max={10000}
                defaultValue={(config?.budgetCents ?? 500) / 100}
              />
            </div>
            <p className="text-muted-foreground">
              Each attempt uses {usd(selected?.cents ?? 0)} of your allowance, even if it fails.
              This isn’t a provider invoice. Both limits reset on the first of the month (UTC).
            </p>
            <Choice
              label="Owner brief"
              name="schedule"
              defaultValue={config?.schedule ?? "off"}
              hint="One attempt per UTC day. Reports appear here for the owner who saves these settings."
            >
              <option value="off">Off</option>
              <option value="daily">Daily overview</option>
              <option value="stock">Only when stock is low or out</option>
            </Choice>
          </Card>
          <div className="flex items-center justify-end gap-3">
            {error && <span className="text-danger">{error}</span>}
            <SubmitButton disabled={pending || !modules.length}>
              {config?.enabled ? "Save changes" : "Enable AI"}
            </SubmitButton>
          </div>
        </ActionForm>
      )}
      <section className="min-w-0 space-y-2 border-t pt-4">
        <h3 className="font-semibold">AI usage</h3>
        <p className="text-muted-foreground">
          This month · {month?.calls ?? 0} requests · {usd(month?.cents ?? 0)} allocated
        </p>
        <p className="text-xs text-muted-foreground">
          Last 30 attempts. Interactive questions and replies aren’t saved.
        </p>
        <ul className="divide-y">
          {history.map((row) => (
            <li key={row.id} className="flex flex-wrap justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="capitalize">
                  {row.mode} · {row.status}
                </p>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {date(row.at)} · {row.provider.split(":").slice(0, 3).join(" / ")} ·{" "}
                  {row.modules.join(", ")}
                </p>
              </div>
              <span className="text-xs tabular-nums">
                {row.tokens !== null && row.tokens + " tokens · "}
                {usd(row.cents)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
