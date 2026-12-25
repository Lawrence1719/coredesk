"use client"

import type { EquipmentCommand, equipmentBoard } from "@templates/production"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { ConfirmButton, prompt } from "@templates/ui/confirm"
import { Choice, ErrorText, Input } from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { equipmentAction, type ProductionResult } from "@/app/actions/production"
import { RecordReference } from "@/components/record-reference"
import { useModuleAction } from "./use-module-action"

type Board = Awaited<ReturnType<typeof equipmentBoard>>
type Props = {
  org: string
  board: Board
  rights: { manage: boolean; book: boolean; maintain: boolean }
}
const hint = "text-sm text-muted-foreground"
const row =
  "grid min-w-0 gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center"
const date = (value: number | string) =>
  new Date(value).toISOString().slice(0, 16).replace("T", " ")
function range(a: number | string, b: number | string) {
  const from = date(a),
    to = date(b)
  return from + " – " + (from.slice(0, 10) === to.slice(0, 10) ? to.slice(11) : to)
}
function useEquipment(org: string) {
  const a = useModuleAction<ProductionResult>()
  return {
    pending: a.pending,
    send: (v: EquipmentCommand, done?: () => void) => a.submit(() => equipmentAction(org, v), done),
    feedback: <ErrorText>{a.formError ?? Object.values(a.errors)[0]}</ErrorText>,
  }
}
function NewMachine({ org, board }: { org: string; board: Board }) {
  const [station, setStation] = useState(board.stations[0]?.id ?? "")
  const [name, setName] = useState("")
  const [setup, setSetup] = useState("0")
  const a = useEquipment(org)
  return (
    <Card className="grid gap-4 p-5">
      <h2 className="font-semibold">Register a machine</h2>
      {!board.stations.length ? (
        <p className={hint}>
          Add a station in{" "}
          <Link href="/production/setup" className="underline">
            Production setup
          </Link>{" "}
          first.
        </p>
      ) : (
        <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_10rem_auto]">
          <Choice
            label="Location and station"
            value={station}
            onChange={(e) => setStation(e.target.value)}
          >
            {board.stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.site} · {s.name}
              </option>
            ))}
          </Choice>
          <Input
            label="Machine name"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Setup (minutes)"
            type="number"
            min={0}
            max={1440}
            value={setup}
            onChange={(e) => setSetup(e.target.value)}
          />
          <ConfirmButton
            disabled={a.pending || !name.trim() || !setup || !station}
            confirmation={{
              title: "Register " + name + "?",
              description: "This machine will be tied to the selected station.",
              confirmLabel: "Add machine",
            }}
            onConfirm={() =>
              a.send({ action: "machine", name, setup: Number(setup), station }, () => setName(""))
            }
          >
            Add machine
          </ConfirmButton>
        </div>
      )}
      {a.feedback}
    </Card>
  )
}
function WindowEditor({
  org,
  machine,
  name,
  service,
}: {
  org: string
  machine: string
  name: string
  service: boolean
}) {
  const [day, setDay] = useState(""),
    [until, setUntil] = useState("")
  const [from, setFrom] = useState("08:00"),
    [to, setTo] = useState("17:00")
  const [reason, setReason] = useState("")
  const start = day && from ? day + "T" + from + ":00Z" : "",
    end = day && to ? (until || day) + "T" + to + ":00Z" : ""
  const label = service ? "Plan service" : "Publish shift"
  const a = useEquipment(org)
  const invalid =
    start && end && (start >= end || (!service && Date.parse(end) - Date.parse(start) > 86400000))
  return (
    <details className="border-t pt-3">
      <summary className="cursor-pointer text-sm font-medium">{label}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          type="date"
          label="Start date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        <Input
          type="time"
          label="Start (UTC)"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Input
          type="date"
          label="End date"
          value={until || day}
          onChange={(e) => setUntil(e.target.value)}
        />
        <Input type="time" label="End (UTC)" value={to} onChange={(e) => setTo(e.target.value)} />
        {service && (
          <Input
            className="sm:col-span-2"
            label="Service required"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        <div className="self-end">
          <ConfirmButton
            disabled={a.pending || !start || !end || !!invalid || (service && !reason.trim())}
            confirmation={{
              title: label + " for " + name + "?",
              description:
                start && end
                  ? range(start, end) +
                    " UTC. " +
                    (service
                      ? "Overlapping bookings and later operations will need rescheduling."
                      : "This publishes working hours for this machine.")
                  : "",
              confirmLabel: label,
            }}
            onConfirm={() =>
              a.send(
                service
                  ? { action: "service", machine, start, end, reason }
                  : { action: "shift", machine, start, end },
                () => {
                  setDay("")
                  setUntil("")
                  setReason("")
                },
              )
            }
          >
            {label}
          </ConfirmButton>
        </div>
      </div>
      {invalid && (
        <ErrorText>
          {service
            ? "Choose an end time after the start."
            : "Shifts must last more than zero and at most 24 hours."}
        </ErrorText>
      )}
      {a.feedback}
    </details>
  )
}
function Machine({ org, board, rights, m }: { m: Board["machines"][number] } & Props) {
  const a = useEquipment(org)
  const tickets = board.tickets.filter((t) => t.machineId === m.id)
  const open = tickets.filter((t) => t.cleared === null)
  const shifts = board.shifts.filter((s) => s.machineId === m.id)
  const available = board.free.filter((s) => s.machineId === m.id)
  const active = open.some((t) => t.start <= board.now)
  return (
    <Card className="grid min-w-0 gap-4 wrap-anywhere p-5">
      <div id={"machine-" + m.id} className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">{m.name}</h2> <RecordReference code={m.businessRef} />
          <p className={hint}>
            {m.site} · {m.station} · {m.setup} min setup
          </p>
        </div>
        {rights.maintain && !open.some((t) => t.end === null) && (
          <Button
            variant="quiet"
            disabled={a.pending}
            onClick={async () => {
              const reason = await prompt({
                title: "Stop " + m.name + " now?",
                description:
                  "Affected timers stop without a handoff. This releases affected bookings and later operations. Stock is unchanged.",
                label: "Fault",
                confirmLabel: "Report breakdown",
                tone: "danger",
                maxLength: 500,
              })
              if (reason)
                a.send({ action: "breakdown", machine: m.id, reason, key: crypto.randomUUID() })
            }}
          >
            Report breakdown
          </Button>
        )}
      </div>
      <div className="grid gap-3 text-sm tabular-nums sm:grid-cols-2">
        <div>
          <h3 className="mb-1 font-medium">Published shifts</h3>
          {shifts.length ? (
            shifts.map((s) => <p key={s.start}>{range(s.start, s.end)}</p>)
          ) : (
            <p className={hint}>No current or upcoming shifts.</p>
          )}
        </div>
        <div>
          <h3 className="mb-1 font-medium">Free capacity</h3>
          {active && <p className="text-danger">Clear active service before starting work.</p>}
          {available.length ? (
            available.map((s) => <p key={s.start}>{range(s.start, s.end)}</p>)
          ) : (
            <p className={hint}>No time available.</p>
          )}
        </div>
      </div>
      {open.map((t) => (
        <div
          key={t.id}
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"
        >
          <div>
            <strong>
              {!t.end
                ? "Breakdown"
                : t.end <= board.now
                  ? "Service overdue"
                  : t.start <= board.now
                    ? "In service"
                    : "Planned service"}
            </strong>{" "}
            · {t.reason}
            <p className={hint}>{t.end ? range(t.start, t.end) : "Since " + date(t.start)}</p>
          </div>
          {rights.maintain && t.start <= board.now && (
            <Button
              variant="quiet"
              disabled={a.pending}
              onClick={async () => {
                const reason = await prompt({
                  title: "Clear service on " + m.name + "?",
                  label: "Repair and test results",
                  description: "This does not restart timers or restore released bookings.",
                  confirmLabel: "Clear service",
                  maxLength: 500,
                })
                if (reason) a.send({ action: "clear", ticket: t.id, reason })
              }}
            >
              Clear service
            </Button>
          )}
        </div>
      ))}
      {a.feedback}
      {rights.book && <WindowEditor org={org} machine={m.id} name={m.name} service={false} />}
      {rights.maintain && <WindowEditor org={org} machine={m.id} name={m.name} service />}
      {tickets.some((t) => t.cleared !== null) && (
        <details className="border-t pt-3 text-sm">
          <summary className="cursor-pointer font-medium">Service history</summary>
          {tickets.map(
            (t) =>
              t.cleared && (
                <p key={t.id} className="mt-2">
                  {range(t.start, t.cleared)} · {t.reason} → {t.resolution}
                </p>
              ),
          )}
        </details>
      )}
    </Card>
  )
}
function Operation({ org, board, rights, card: c }: Props & { card: Board["cards"][number] }) {
  const a = useEquipment(org)
  const { booking, proposal } = c
  const plan = booking ?? proposal
  const m = board.machines.find((m) => m.id === plan?.machine)
  const station = board.stations.find((s) => s.id === c.stationId)
  const last = plan?.slots.at(-1)?.end
  const late = last && c.dueOn && last.slice(0, 10) > c.dueOn
  return (
    <article className={row}>
      <div>
        <Link
          className="text-sm underline underline-offset-4"
          href={"/production/work-orders/" + c.orderId}
        >
          {c.number} · {c.product}
        </Link>
        <h2 className="mt-1 font-semibold">
          {c.step}. {c.operation}
        </h2>
        <p className={hint}>
          {station?.site} · {station?.name} · {c.run} min run
        </p>
        {c.dueOn && (
          <p className={hint}>
            Due {c.dueOn}
            {late && <strong className="text-danger"> · Late finish</strong>}
          </p>
        )}
      </div>
      <div className="text-sm tabular-nums">
        {!booking && c.interrupted && (
          <p className="font-medium text-danger">Reschedule after downtime</p>
        )}
        {plan && m ? (
          <>
            <strong>
              {booking ? (booking.expired ? "Expired" : "Booked") : "Suggested"} · {m.name}
            </strong>
            {proposal && <p className={hint}>{proposal.minutes} min including setup</p>}
            {plan.slots.map((s) => (
              <p key={s.start}>{range(s.start, s.end)}</p>
            ))}
          </>
        ) : (
          <p className={hint}>
            {c.waiting
              ? "Book or finish the preceding operation first."
              : "No machine fits. Check this station’s shifts and maintenance."}
          </p>
        )}
      </div>
      <div className="md:w-32 md:text-right">
        {rights.book && proposal && (
          <ConfirmButton
            disabled={a.pending}
            confirmation={{
              title: "Book " + m?.name + " for " + c.number + "?",
              description:
                "Finish: " +
                date(proposal.slots.at(-1)?.end ?? 0) +
                " UTC." +
                (proposal.late ? " This is after the due date." : ""),
              confirmLabel: "Book time",
            }}
            onConfirm={() => a.send({ action: "book", ...proposal })}
          >
            Book time
          </ConfirmButton>
        )}
        {rights.book &&
          booking &&
          (c.running ? (
            <span className={hint}>Pause to release</span>
          ) : (
            <Button
              variant="quiet"
              disabled={a.pending}
              onClick={async () => {
                const reason = await prompt({
                  title: "Release " + c.number + " · " + c.operation + "?",
                  label: "Reason",
                  maxLength: 500,
                  description:
                    "This also releases later operations on this order. Book replacement time separately.",
                  confirmLabel: "Release time",
                })
                if (reason) a.send({ action: "release", booking: booking.id, reason })
              }}
            >
              Release time
            </Button>
          ))}
        {a.feedback}
      </div>
    </article>
  )
}
export function Equipment({ schedule, ...props }: Props & { schedule: boolean }) {
  const router = useRouter()
  const { board, rights } = props
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          className="underline underline-offset-4"
          href={schedule ? "/production/machines" : "/production/schedule"}
        >
          {schedule ? "Machines & maintenance" : "Production schedule"}
        </Link>
        <span className="ml-auto text-muted-foreground">
          <span className="hidden sm:inline">All times </span>UTC
        </span>
        <Button variant="quiet" onClick={() => router.refresh()}>
          Refresh
        </Button>
      </div>
      {schedule ? (
        board.cards.length ? (
          <Card className="divide-y wrap-anywhere p-5">
            {board.cards.map((c) => (
              <Operation {...props} card={c} key={c.id} />
            ))}
          </Card>
        ) : (
          <EmptyState
            title="No operations to schedule"
            description="Release a work order that requires machine bookings. Finished cards leave this queue."
          />
        )
      ) : (
        <>
          {rights.manage && <NewMachine org={props.org} board={board} />}
          {board.machines.map((m) => (
            <Machine {...props} key={m.id} m={m} />
          ))}
          {!board.machines.length && !rights.manage && (
            <EmptyState
              title="No machines yet"
              description="Ask a production manager to register machines at your station."
            />
          )}
        </>
      )}
    </>
  )
}
