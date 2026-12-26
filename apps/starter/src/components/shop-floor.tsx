"use client"

import type { CardCommand, ShopCard, ShopPolicy, shopSetup } from "@coredesk/production"
import { formatQuantity } from "@coredesk/production/definitions"
import { Button } from "@coredesk/ui/button"
import { Card } from "@coredesk/ui/card"
import { ConfirmButton } from "@coredesk/ui/confirm"
import { ActionForm, Choice, ErrorText, Input } from "@coredesk/ui/form"
import Link from "next/link"
import { useEffect, useState } from "react"
import {
  applyRouteAction,
  cardAction,
  type ProductionResult,
  policyAction,
  reviewReleaseAction,
  reviewTimeAction,
  routeAction,
  stationAction,
} from "@/app/actions/production"
import { QRLabel } from "@/components/qr-label"
import { useModuleAction } from "./use-module-action"

type Setup = Awaited<ReturnType<typeof shopSetup>>
const help = "text-sm text-muted-foreground"
const panel = "grid min-w-0 gap-4 p-5"
function Feedback({
  state,
  success,
}: {
  state: ReturnType<typeof useModuleAction<ProductionResult>>
  success?: string
}) {
  return (
    <>
      <ErrorText>{state.formError ?? Object.values(state.errors)[0]}</ErrorText>
      {state.ok && success && (
        <p role="status" className="text-sm">
          {success}
        </p>
      )}
    </>
  )
}
function Policy({ org, policy }: { org: string; policy: ShopPolicy }) {
  const [draft, set] = useState(policy)
  const action = useModuleAction<ProductionResult>()
  return (
    <Card className={panel}>
      <h2 className="font-semibold">New work orders</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Choice
          label="Starting preset"
          value={draft.preset}
          onChange={(e) => {
            const preset = e.target.value as ShopPolicy["preset"]
            set({
              ...draft,
              preset,
              cards: draft.equipment || preset !== "basic",
              review: preset === "advanced",
            })
          }}
          hint="Presets set cards and review. Machine bookings require job cards."
        >
          <option value="basic">Basic · Direct release</option>
          <option value="standard">Standard · Job cards</option>
          <option value="advanced">Advanced · Cards and review</option>
        </Choice>
        <div className="grid gap-3 text-sm">
          {(["cards", "review", "materials"] as const).map((key) => (
            <label key={key} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={draft[key]}
                disabled={
                  (key === "cards" && draft.equipment) ||
                  (key === "materials" && draft.standard !== null)
                }
                onChange={(e) => set({ ...draft, [key]: e.target.checked })}
              />
              <span>
                <strong className="block font-medium">
                  {key === "cards"
                    ? "Use job cards"
                    : key === "review"
                      ? "Require release review"
                      : "Track materials & WIP"}
                </strong>
                <span className={help}>
                  {key === "cards"
                    ? "Publish a route for each recipe and location before release."
                    : key === "materials"
                      ? "Reserve inputs at the order location and track unused issues until they are consumed or returned."
                      : "A different reviewer must approve each draft in Approvals, even when general rules are off."}
                </span>
              </span>
            </label>
          ))}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.equipment}
              onChange={(e) =>
                set({
                  ...draft,
                  equipment: e.target.checked,
                  cards: e.target.checked || draft.cards,
                })
              }
            />
            <span>
              <strong className="block font-medium">Require machine bookings</strong>
              <span className={help}>
                Set up machines and shifts, then book time for each job card before work starts.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.standard !== null}
              onChange={(e) =>
                set({
                  ...draft,
                  materials: e.target.checked || draft.materials,
                  standard: e.target.checked ? "" : null,
                })
              }
            />
            <span>
              <strong className="block font-medium">Require final inspection</strong>
              <span className={help}>
                Track inputs and hold output until a different inspector passes it and a receiver
                posts it to stock.
              </span>
            </span>
          </label>
        </div>
      </div>
      {draft.standard !== null && (
        <Input
          label="Final inspection standard"
          maxLength={500}
          placeholder="Bore 10 ± 0.1 mm. No burrs."
          value={draft.standard}
          onChange={(e) => set({ ...draft, standard: e.target.value })}
          hint="Applies to all new work orders. Assign an independent inspector at each location."
        />
      )}
      <div>
        <ConfirmButton
          disabled={
            action.pending ||
            draft.standard?.trim() === "" ||
            JSON.stringify(draft) === JSON.stringify(policy)
          }
          confirmation={{
            title: "Change production settings?",
            description: "Only new drafts will use these settings.",
            confirmLabel: "Save settings",
          }}
          onConfirm={() => action.submit(() => policyAction(org, draft))}
        >
          Save settings
        </ConfirmButton>
      </div>
      <Feedback state={action} success="Settings saved." />
    </Card>
  )
}
export function ProductionSetup({ org, setup }: { org: string; setup: Setup }) {
  const [site, chooseSite] = useState(setup.locations[0]?.id ?? "")
  const [bom, chooseBom] = useState(setup.recipes[0]?.id ?? "")
  const stations = setup.stations.filter((s) => s.location_id === site)
  const recipe = setup.recipes.find((r) => r.id === bom)
  const route = setup.routes.find((r) => r.location_id === site && r.bom_id === bom)
  const station = useModuleAction<ProductionResult>()
  const publish = useModuleAction<ProductionResult>()
  return (
    <>
      <Policy key={setup.policy.version} org={org} policy={setup.policy} />
      <Card className={panel}>
        <h2 className="font-semibold">Workstations and routes</h2>
        {!site ? (
          <p className={help}>
            Ask an inventory manager to set up a stock location and give you movement access.
          </p>
        ) : (
          <>
            <Choice
              className="sm:max-w-sm"
              label="Stock location"
              value={site}
              onChange={(e) => {
                chooseSite(e.target.value)
                station.reset()
                publish.reset()
              }}
            >
              {setup.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Choice>
            <ActionForm
              key={site}
              pending={station.pending}
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const form = e.currentTarget
                const name = String(new FormData(form).get("name") ?? "")
                station.submit(
                  () => stationAction(org, site, name),
                  () => form.reset(),
                )
              }}
            >
              <Input
                className="min-w-0 grow sm:max-w-sm"
                name="name"
                label="New workstation"
                placeholder="Cutting bench"
                required
                maxLength={80}
              />
              <Button variant="ghost" disabled={station.pending}>
                Add station
              </Button>
            </ActionForm>
            <Feedback state={station} />
            {stations.length ? (
              <p className={help}>At this location: {stations.map((s) => s.name).join(", ")}</p>
            ) : (
              <p className={help}>Add your first station here, then assign each operation below.</p>
            )}
            <div className="grid gap-4 border-t pt-4">
              {recipe ? (
                <>
                  <Choice
                    className="sm:max-w-sm"
                    label="Recipe"
                    value={bom}
                    onChange={(e) => {
                      chooseBom(e.target.value)
                      publish.reset()
                    }}
                  >
                    {setup.recipes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · v{r.version}
                      </option>
                    ))}
                  </Choice>
                  {stations.length > 0 && (
                    <RouteEditor
                      key={site + bom + route?.version}
                      recipe={recipe}
                      route={route}
                      stations={stations}
                      pending={publish.pending}
                      save={(ids) =>
                        publish.submit(() => routeAction(org, bom, site, ids, route?.version ?? 0))
                      }
                    />
                  )}
                  <Feedback
                    state={publish}
                    success="Route published. Existing drafts can apply it before release."
                  />
                </>
              ) : (
                <p className={help}>
                  Add operations to a{" "}
                  <Link href="/production/recipes" className="underline">
                    recipe
                  </Link>{" "}
                  to build a route.
                </p>
              )}
            </div>
          </>
        )}
      </Card>
    </>
  )
}
function RouteEditor({
  recipe,
  stations,
  route,
  pending,
  save,
}: {
  recipe: Setup["recipes"][number]
  stations: Setup["stations"]
  route?: Setup["routes"][number]
  pending: boolean
  save: (ids: string[]) => void
}) {
  const [ids, set] = useState(route?.stations ?? recipe.operations.map(() => stations[0]?.id ?? ""))
  return (
    <>
      <p className={help}>
        {route ? "Published route v" + route.version + ". " : ""}Work follows the recipe in this
        order. Each step can hand off part of the batch.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {recipe.operations.map((op, i) => (
          <Choice
            key={String(i) + op}
            label={i + 1 + ". " + op}
            value={ids[i]}
            onChange={(e) => set(ids.map((v, j) => (i === j ? e.target.value : v)))}
          >
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Choice>
        ))}
      </div>
      <div>
        <ConfirmButton
          disabled={pending || route?.stations.join() === ids.join()}
          confirmation={{
            title: "Publish this route?",
            description:
              "New drafts at this location will use this sequence. Released work stays on its original route.",
            confirmLabel: "Publish route",
          }}
          onConfirm={() => save(ids)}
        >
          Publish route
        </ConfirmButton>
      </div>
    </>
  )
}

export function DraftControls({
  org,
  id,
  revision,
  route,
  request,
}: {
  org: string
  id: string
  revision: number
  route: boolean
  request: boolean
}) {
  const a = useModuleAction<ProductionResult>()
  return (
    <div className="flex flex-wrap items-center gap-2">
      {request && (
        <ConfirmButton
          disabled={a.pending}
          confirmation={{
            title: "Request release review?",
            description:
              "An independent reviewer will see this draft in Approvals. You still release it after approval.",
            confirmLabel: "Send for review",
          }}
          onConfirm={() => a.submit(() => reviewReleaseAction(org, id, revision))}
        >
          Send for review
        </ConfirmButton>
      )}
      {route && (
        <ConfirmButton
          variant="ghost"
          disabled={a.pending}
          confirmation={{
            title: "Apply latest route?",
            description: "Changing the route invalidates any release review.",
            confirmLabel: "Apply route",
          }}
          onConfirm={() => a.submit(() => applyRouteAction(org, id, revision))}
        >
          Apply latest route
        </ConfirmButton>
      )}
      <Feedback state={a} />
    </div>
  )
}

function Timer({ card }: { card: ShopCard }) {
  const [elapsed, set] = useState(0)
  useEffect(() => {
    set(0)
    if (!card.started || (card.equipment && !card.slotLive)) return
    const start = Date.now()
    const end = card.slotEnd ? Date.parse(card.slotEnd) : Infinity
    const timer = setInterval(
      () => set(Math.max(0, Math.floor((Math.min(Date.now(), end) - start) / 1000))),
      1000,
    )
    return () => clearInterval(timer)
  }, [card.started, card.seconds, card.slotLive, card.slotEnd, card.equipment])
  const s = Math.floor(card.seconds) + elapsed
  return (
    <span className="tabular-nums">
      {Math.floor(s / 3600)}:{String(Math.floor(s / 60) % 60).padStart(2, "0")}:
      {String(s % 60).padStart(2, "0")}
    </span>
  )
}
function Operation({
  org,
  card: c,
  active,
  links,
}: {
  org: string
  card: ShopCard
  active: boolean
  links: boolean
}) {
  const a = useModuleAction<ProductionResult>()
  const [person, select] = useState(c.assignee ?? "")
  const [qty, setQty] = useState("")
  const done = c.done === c.target
  const state = done
    ? "Finished"
    : !active
      ? "Closed"
      : c.equipment && !c.slotLive
        ? c.started
          ? "Booking ended"
          : "Waiting for machine time"
        : c.started
          ? "Running"
          : !c.available
            ? "Waiting for step " + (c.step - 1)
            : !c.assignee
              ? "Unassigned"
              : c.seconds
                ? "Paused"
                : "Ready"
  const send = (command: CardCommand) => a.submit(() => cardAction(org, c.id, c.revision, command))
  return (
    <li className="grid min-w-0 items-center gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,auto)]">
      <div className="grid min-w-0 gap-1 wrap-anywhere">
        {links && (
          <Link
            href={"/production/work-orders/" + c.orderId}
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            {c.number} · {c.product} · {c.site}
          </Link>
        )}
        <h3 className="font-semibold">
          {c.step}. {c.operation}{" "}
          <span className="font-normal text-muted-foreground">· {c.station}</span>
        </h3>
        {active && (
          <QRLabel
            compact
            name={c.operation}
            reference={c.number + " · Step " + c.step}
            value={"CD:JC:" + c.id}
          />
        )}
        <p className="text-sm tabular-nums">
          {formatQuantity(c.done)} of {formatQuantity(c.target, c.unit)} done
          {active && !done && c.available > 0 && " · " + formatQuantity(c.available) + " ready"}
        </p>
        <p className={help}>
          {c.equipment && !done && active && (
            <span className="block">
              {c.machine && c.slotStart && c.slotEnd
                ? c.machine +
                  " · " +
                  new Date(c.slotStart).toISOString().slice(0, 16).replace("T", " ") +
                  " – " +
                  new Date(c.slotEnd).toISOString().slice(0, 16).replace("T", " ") +
                  " UTC"
                : "No upcoming booking. Ask the planner to schedule this card."}
              {!c.slotLive && c.machine && " · Refresh when the shift starts or after service."}
              {!c.slotLive && c.started && " Pause the expired timer before continuing."}
            </span>
          )}
          <span className={c.started ? "font-medium text-foreground" : ""}>{state}</span>
          {c.operator && " · " + c.operator} · <Timer card={c} />
        </p>
      </div>
      {active && !done && (
        <div className="grid gap-2 lg:max-w-sm">
          {c.dispatch && c.started && !c.people.some((p) => p.id === c.assignee) && (
            <ConfirmButton
              disabled={a.pending}
              confirmation={{
                title: "Pause this timer?",
                description:
                  "The operator no longer has access. Keep their recorded time without handing off any units, then reassign the card.",
                confirmLabel: "Pause timer",
              }}
              onConfirm={() => send({ action: "recover" })}
            >
              Recover timer
            </ConfirmButton>
          )}
          {c.dispatch &&
            !c.started &&
            (c.people.length ? (
              <div className="flex items-end gap-2">
                <Choice
                  className="min-w-0 flex-1"
                  label="Operator"
                  value={person}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">Choose operator</option>
                  {c.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Choice>
                <Button
                  disabled={a.pending || !person || person === c.assignee}
                  variant="ghost"
                  onClick={() => send({ action: "assign", userId: person })}
                >
                  {c.assignee ? "Reassign" : "Assign"}
                </Button>
              </div>
            ) : (
              <p className={help}>No eligible operators at this location.</p>
            ))}
          {c.mine &&
            c.available > 0 &&
            (c.started ? (
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  className="min-w-24 flex-1"
                  label="Units done"
                  value={qty}
                  placeholder={formatQuantity(c.available)}
                  inputMode="decimal"
                  onChange={(e) => setQty(e.target.value)}
                />
                <ConfirmButton
                  disabled={a.pending || !qty.trim() || (c.equipment && !c.slotLive)}
                  confirmation={{
                    title: "Hand off " + qty + " " + c.unit + "?",
                    description:
                      "This stops your timer and records progress. Stock does not change.",
                    confirmLabel: "Hand off",
                  }}
                  onConfirm={() => send({ action: "report", quantity: qty })}
                >
                  Hand off
                </ConfirmButton>
                <Button
                  disabled={a.pending}
                  variant="ghost"
                  onClick={() => send({ action: "pause" })}
                >
                  Pause
                </Button>
              </div>
            ) : (
              <Button
                disabled={a.pending || (c.equipment && !c.slotLive)}
                onClick={() => send({ action: "start" })}
              >
                {c.seconds ? "Resume" : "Start"}
              </Button>
            ))}
          <Feedback state={a} />
        </div>
      )}
    </li>
  )
}
export function CardList({
  org,
  cards,
  active,
  links = false,
}: {
  org: string
  cards: ShopCard[]
  active: boolean
  links?: boolean
}) {
  return (
    <ol className="min-w-0 divide-y rounded-xl border">
      {cards.map((c) => (
        <Operation key={c.id + ":" + c.revision} org={org} card={c} active={active} links={links} />
      ))}
    </ol>
  )
}

export function TimeReview({ org, id, version }: { org: string; id: string; version: number }) {
  const a = useModuleAction<ProductionResult>()
  return (
    <div className="grid justify-items-start gap-2">
      <ConfirmButton
        disabled={a.pending}
        confirmation={{
          title: "Send card time for review?",
          description:
            "Output waits for a decision. Approved time replaces recipe or manual minutes for this batch. Starting another timer invalidates the review.",
          confirmLabel: "Request review",
        }}
        onConfirm={() => a.submit(() => reviewTimeAction(org, id, version))}
      >
        Request time review
      </ConfirmButton>
      <Feedback state={a} success="Review requested." />
    </div>
  )
}
