"use client"

import { Button } from "@templates/ui/button"
import { Card, PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  Choice,
  ErrorText,
  Field,
  FormFooter,
  SubmitButton,
} from "@templates/ui/form"
import { Dialog, DialogClose, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import {
  ArrowRight,
  CalendarDays,
  Contact,
  Copy,
  CreditCard,
  KeyRound,
  Mail,
  MessagesSquare,
  Plus,
  RefreshCw,
  Store,
  Webhook,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  connectAction,
  previewAction,
  publishAction,
  retryAction,
  revokeAction,
} from "@/app/actions/integrations"
import type { AiPanel } from "@/lib/ai/settings"
import { fixedScopes, type Kind, kinds, label, providers } from "@/lib/integrations/catalog"
import type { Preview } from "@/lib/integrations/providers"
import type { Settings } from "@/lib/integrations/registry"
import { AISettings } from "./ai-settings"

type App = Settings["apps"][number]
const icons = {
  api: KeyRound,
  webhook: Webhook,
  email: Mail,
  slack: MessagesSquare,
  store: Store,
  calendar: CalendarDays,
  contacts: Contact,
  stripe: CreditCard,
}
const date = (v: Date) => v.toISOString().slice(0, 16).replace("T", " ") + " UTC"
const endpoint = (kind: Kind) =>
  kind === "store" ? "POST /api/integrations/orders" : "GET /api/integrations/events"
function setup(data: Settings, kind: Kind) {
  const { access, targets } = data
  if (kind === "store" && !access.orders) return "Enable Orders in Settings → Modules first."
  if (kind === "contacts" && !access.crm)
    return "Enable Customers and deals in Settings → Modules first."
  if (kind === "calendar" && !access.bookings) return "Enable Bookings in Settings → Modules first."
  if (kind === "stripe" && !access.invoicing) return "Enable Invoicing in Settings → Modules first."
  if (!fixedScopes[kind] && !access.scopes.length)
    return "Enable a source module before subscribing to events."
  if (kind !== "store" && kind !== "api" && !targets.some((t) => t.kind === kind))
    return (
      "Ask your host to configure an approved " +
      providers[kind].name +
      " destination for this business. Credentials stay on the server."
    )
}

function AddApp({ data, initial, close }: { data: Settings; initial: Kind; close: () => void }) {
  const router = useRouter()
  const [kind, setKind] = useState<Kind>(initial)
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [key, setKey] = useState("")
  const blocked = setup(data, kind)
  const targets = data.targets.filter((t) => t.kind === kind)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close()
      }}
    >
      <ModalContent
        title={key ? "Save your API key" : "Connect an app"}
        busy={pending}
        dismissOnOutsideClick={false}
      >
        {key ? (
          <div className="grid min-w-0 gap-4 text-sm">
            <p>
              This key is shown only once. Save it securely before closing. Use it as a Bearer token
              with <code className="break-all">{endpoint(kind)}</code>.
            </p>
            <code className="select-all break-all rounded-md bg-muted p-3">{key}</code>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(key)
                    toast.success("Key copied")
                  } catch {
                    toast.error("Select the key and copy it manually.")
                  }
                }}
              >
                <Copy />
                Copy key
              </Button>
              <Button onClick={close}>Done</Button>
            </div>
          </div>
        ) : (
          <ActionForm
            pending={pending}
            className="grid min-w-0 gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              const name = String(form.get("name") ?? "").trim()
              const scopes = form.getAll("scopes").map(String)
              if (!name || (!fixedScopes[kind] && !scopes.length)) {
                setError("Enter an app name and choose at least one event.")
                return
              }
              const target = form.get("target")
              if (
                !(await confirmForm(e.currentTarget, {
                  title: "Connect " + name + "?",
                  description: [providers[kind].name, target, ...scopes.map(label)]
                    .filter(Boolean)
                    .join(" · "),
                  confirmLabel: "Connect app",
                }))
              )
                return
              start(async () => {
                const result = await connectAction(data.orgId, { name, kind, target, scopes })
                if (!result.ok) {
                  setError(result.error)
                  return
                }
                router.refresh()
                if (result.data.key) setKey(result.data.key)
                else {
                  toast.success("App connected")
                  close()
                }
              })
            }}
          >
            <Choice
              label="Connection type"
              value={kind}
              disabled={pending}
              name="kind"
              onChange={(e) => {
                setKind(e.target.value as Kind)
                setError("")
              }}
              hint={providers[kind].description}
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {providers[k].name}
                </option>
              ))}
            </Choice>
            {blocked ? (
              <div className="grid gap-3 text-sm">
                <p>{blocked}</p>
                <p className="text-xs text-muted-foreground">Business ID</p>
                <code className="break-all select-all">{data.orgId}</code>
              </div>
            ) : (
              <fieldset key={kind} disabled={pending} className="grid min-w-0 gap-4">
                <Field
                  label="App name"
                  placeholder="e.g. Northwind storefront"
                  required
                  name="name"
                  maxLength={80}
                />
                {targets.length > 0 && (
                  <Choice label="Destination" name="target" defaultValue={targets[0]?.id}>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id}
                      </option>
                    ))}
                  </Choice>
                )}
                {!fixedScopes[kind] && (
                  <fieldset className="min-w-0">
                    <legend className="text-sm font-medium">Events to share</legend>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Only new events, across all sites in this business.
                    </p>
                    <div className="mt-2 grid max-h-56 gap-1 overflow-auto rounded-md border p-2 sm:grid-cols-2">
                      {data.access.scopes.map((s) => (
                        <label
                          className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-accent"
                          key={s}
                        >
                          <input
                            type="checkbox"
                            name="scopes"
                            value={s}
                            className="size-4 shrink-0 accent-primary"
                          />
                          {label(s)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </fieldset>
            )}
            <FormFooter error={error}>
              <DialogClose asChild>
                <CancelButton />
              </DialogClose>
              {!blocked && <SubmitButton pendingLabel="Connecting…">Connect app</SubmitButton>}
            </FormFooter>
          </ActionForm>
        )}
      </ModalContent>
    </Dialog>
  )
}

function ProviderDialog({ app, orgId, close }: { app: App; orgId: string; close: () => void }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [items, setItems] = useState<Preview[]>()
  const stripe = app.kind === "stripe"
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !pending) close()
      }}
    >
      <ModalContent title={app.name} busy={pending} description={providers[app.kind].description}>
        <ActionForm
          pending={pending}
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            const term = String(new FormData(e.currentTarget).get("term") ?? "")
            start(async () => {
              setError("")
              setItems(undefined)
              const r = await previewAction(orgId, app.id, term)
              if (!r.ok) setError(r.error)
              else {
                setItems(r.data)
                if (stripe) router.refresh()
              }
            })
          }}
        >
          {!stripe && (
            <Field
              label={app.kind === "contacts" ? "Customer name" : "Upcoming booking service"}
              name="term"
              maxLength={80}
              placeholder="Leave blank to see up to 50 records"
            />
          )}
          <SubmitButton pendingLabel="Loading…">
            {stripe ? "Load latest 20 payments" : "Find records"}
          </SubmitButton>
        </ActionForm>
        <ErrorText>{error}</ErrorText>
        {items && (
          <ul className="mt-4 divide-y text-sm">
            {!items.length && <li>No records found.</li>}
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 py-3">
                <div className="min-w-0 wrap-anywhere">
                  <div className="font-medium">{item.title}</div>
                  <p className="text-xs text-muted-foreground">{item.detail}</p>
                </div>
                {!stripe &&
                  (item.state ? (
                    <span>{item.state === "sent" ? "Sent" : "Check Google"}</span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={async () => {
                        if (
                          !(await confirm({
                            title: "Send this record to " + app.target + "?",
                            description: item.title + " · " + item.detail,
                            confirmLabel: "Send to Google",
                          }))
                        )
                          return
                        start(async () => {
                          setError("")
                          const r = await publishAction(orgId, app.id, item.id, item.revision ?? "")
                          if (!r.ok) {
                            setError(r.error)
                            return
                          }
                          setItems(
                            items.map((i) => (i.id === item.id ? { ...i, state: "sent" } : i)),
                          )
                          router.refresh()
                        })
                      }}
                    >
                      Send
                    </Button>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </ModalContent>
    </Dialog>
  )
}

export function Integrations({ data, ai }: { data: Settings; ai: AiPanel }) {
  const router = useRouter()
  const [tab, setTab] = useState("Connected apps")
  const [add, setAdd] = useState<Kind>()
  const [provider, setProvider] = useState<App>()
  const [pending, start] = useTransition()
  const [filter, setFilter] = useState("")
  const [revoked, setRevoked] = useState(false)
  const active = data.apps.filter((a) => !a.revokedAt)
  const apps = data.apps.filter(
    (a) =>
      (revoked || !a.revokedAt) &&
      [a.name, a.target, providers[a.kind].name]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  )
  const empty = !active.length && !revoked
  return (
    <div className="grid min-w-0 gap-5">
      <PageHeader
        title="Integrations"
        description="Manage how this business shares data with other apps."
        actions={
          <Button size="sm" onClick={() => setAdd("api")}>
            <Plus />
            Connect app
          </Button>
        }
      />
      <div className="flex items-center justify-between gap-x-2 border-b sm:justify-start sm:gap-x-5">
        {["Connected apps", "Directory", "CoreDesk AI", "Activity"].map((t) => (
          <button
            key={t}
            type="button"
            aria-label={t}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "shrink-0 border-b-2 py-3 text-xs font-medium sm:text-sm",
              tab === t
                ? "border-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t === "CoreDesk AI" ? (
              <>
                <span className="hidden sm:inline">CoreDesk </span>AI
              </>
            ) : (
              t
            )}
          </button>
        ))}
      </div>
      {tab === "CoreDesk AI" && <AISettings key={ai.config?.revision ?? "new"} data={ai} />}
      {tab === "Connected apps" && (
        <>
          {data.apps.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <input
                aria-label="Search connected apps"
                placeholder="Search apps or providers…"
                className="h-9 w-full rounded-md border bg-transparent px-3 sm:w-64"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={revoked}
                  onChange={(e) => setRevoked(e.target.checked)}
                />
                Include revoked
              </label>
            </div>
          )}
          {empty ? (
            <Card className="flex flex-col items-center gap-2 py-10 text-center">
              <div className="mb-2 flex items-center text-muted-foreground" aria-hidden>
                <KeyRound className="size-7" />
                <span className="mx-3 w-8 border-t border-dashed border-muted-foreground" />
                <Webhook className="size-8" />
              </div>
              <h2 className="font-semibold">No apps connected</h2>
              <p className="max-w-sm text-sm text-muted-foreground">
                Start with a read-only event feed, or browse the directory to find a service you
                use.
              </p>
              <Button className="mt-3" variant="ghost" onClick={() => setTab("Directory")}>
                Browse directory <ArrowRight />
              </Button>
            </Card>
          ) : (
            <Card className="divide-y px-5 py-0">
              {!apps.length && <p className="py-6 text-sm">No matching apps.</p>}
              {apps.map((app) => {
                const Icon = icons[app.kind],
                  blocked =
                    setup(data, app.kind) ||
                    (app.target &&
                    !data.targets.some((t) => t.id === app.target && t.kind === app.kind)
                      ? "Destination unavailable"
                      : null)
                const inactive =
                  !fixedScopes[app.kind] &&
                  app.scopes.some((s) => !data.access.scopes.some((v) => v === s))
                return (
                  <div
                    key={app.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-5 text-sm"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                      <div className="grid min-w-0 gap-1 wrap-anywhere">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-semibold">{app.name}</h2>
                          <span
                            className={cn(
                              "text-xs",
                              app.revokedAt || blocked || inactive
                                ? "text-muted-foreground"
                                : "text-success",
                            )}
                          >
                            {app.revokedAt
                              ? "Revoked"
                              : blocked
                                ? "Needs setup"
                                : inactive
                                  ? "Some sources disabled"
                                  : "Enabled"}
                          </span>
                        </div>
                        <p>
                          {providers[app.kind].name}
                          {app.target && " · " + app.target}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {app.scopes.map(label).join(", ")}
                        </p>
                        {!app.revokedAt && blocked && <p className="text-xs">{blocked}</p>}
                        {!app.target && !app.revokedAt && (
                          <code className="text-xs">{endpoint(app.kind)}</code>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {app.revokedAt
                            ? "Revoked " + date(app.revokedAt)
                            : app.lastUsedAt
                              ? "Last used " + date(app.lastUsedAt)
                              : "Added " + date(app.createdAt) + " · Not used yet"}
                        </p>
                      </div>
                    </div>
                    {!app.revokedAt && (
                      <div className="flex flex-wrap items-center gap-1">
                        {!blocked && ["calendar", "contacts", "stripe"].includes(app.kind) && (
                          <Button variant="ghost" size="sm" onClick={() => setProvider(app)}>
                            {app.kind === "stripe" ? "Payments" : "Send records"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={pending}
                          onClick={async () => {
                            if (
                              !(await confirm({
                                title: "Revoke " + app.name + "?",
                                description:
                                  "Future requests and deliveries will stop. You’ll need a new connection to restore access.",
                                confirmLabel: "Revoke access",
                              }))
                            )
                              return
                            start(async () => {
                              const r = await revokeAction(data.orgId, app.id)
                              if (!r.ok) toast.error(r.error)
                              else {
                                router.refresh()
                                toast.success("Access revoked")
                              }
                            })
                          }}
                        >
                          Revoke
                        </Button>
                      </div>
                    )}
                  </div>
                )
              })}
            </Card>
          )}
        </>
      )}
      {tab === "Directory" && (
        <Card className="divide-y px-5 py-0">
          {kinds.map((k) => {
            const Icon = icons[k]
            return (
              <div key={k} className="flex items-center gap-3 py-4">
                <Icon className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold">{providers[k].name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{providers[k].description}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setAdd(k)}>
                  {setup(data, k) ? "Set up" : "Connect"}
                </Button>
              </div>
            )
          })}
        </Card>
      )}
      {tab === "Activity" && (
        <div className="grid min-w-0 gap-4 text-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Recent deliveries</h2>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => start(() => router.refresh())}
            >
              <RefreshCw /> Refresh
            </Button>
          </div>
          <p className="text-muted-foreground">
            Latest 100 outgoing notifications. For connection changes and Google exports, open the{" "}
            <Link href="/settings/audit-log" className="underline">
              audit log
            </Link>
            .
          </p>
          <Card className="divide-y px-5 py-0">
            {!data.activity.length && (
              <p className="py-6 text-muted-foreground">No outgoing notifications yet.</p>
            )}
            {data.activity.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-4">
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">
                    {row.name} · {label(row.type)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {date(row.at)} · {row.revoked && row.status !== "done" ? "Stopped" : row.status}{" "}
                    · {row.attempts} attempts {row.result && " · " + row.result}
                  </p>
                  {row.next && !row.revoked && row.status === "failed" && (
                    <p className="text-xs">Retry due {date(row.next)}</p>
                  )}
                </div>
                {row.status === "failed" && !row.revoked && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: "Retry this delivery?",
                          description: "Check the destination first to avoid a duplicate.",
                          confirmLabel: "Retry",
                        })
                      )
                        start(async () => {
                          const r = await retryAction(data.orgId, row.id, row.attempts)
                          if (!r.ok) toast.error(r.error)
                          else if (!r.data) toast.error("Delivery failed. Check the destination.")
                          else toast.success("Delivered")
                          router.refresh()
                        })
                    }}
                  >
                    Retry
                  </Button>
                )}
              </div>
            ))}
          </Card>
          {!!data.orders.length && (
            <>
              <h2 className="font-semibold">Store orders</h2>
              <Card className="divide-y px-5 py-0">
                {data.orders.map((o) => (
                  <div key={o.id} className="flex flex-wrap justify-between gap-2 py-3">
                    <span className="wrap-anywhere">
                      {o.name} · {o.externalId}
                    </span>
                    {data.access.orders && o.exists && (
                      <Link href={"/orders/" + o.id} className="underline">
                        View order
                      </Link>
                    )}
                  </div>
                ))}
              </Card>
            </>
          )}
        </div>
      )}
      {add && <AddApp data={data} initial={add} close={() => setAdd(undefined)} />}
      {provider && (
        <ProviderDialog app={provider} orgId={data.orgId} close={() => setProvider(undefined)} />
      )}
    </div>
  )
}
