"use client"

import type { MaterialCommand, MaterialRow } from "@templates/production"
import { formatMoney, formatQuantity } from "@templates/production/definitions"
import { Button } from "@templates/ui/button"
import { ConfirmButton } from "@templates/ui/confirm"
import { Choice, ErrorText, Input } from "@templates/ui/form"
import { useRef, useState } from "react"
import { moveMaterialAction, type ProductionResult } from "@/app/actions/production"
import { useModuleAction } from "./use-module-action"

type VisibleLine = Omit<MaterialRow, "wipCents" | "lots"> & {
  wipCents: number | null
  lots: (Pick<MaterialRow["lots"][number], "id" | "available" | "createdAt"> & {
    cents: number | null
  })[]
}
type Access = { org: string; canReserve: boolean; canReturn: boolean }
const labels = { reserve: "Reserve", release: "Release hold", return: "Return unused" }
type Action = MaterialCommand["action"]

export function MaterialControl({ lines, ...access }: Access & { lines: VisibleLine[] }) {
  return (
    <section className="grid min-w-0 gap-3 border-t pt-4">
      <h3 className="text-sm font-semibold">Reservations & work in progress</h3>
      {lines.map((line) => (
        <Line key={line.materialId + ":" + line.revision} line={line} {...access} />
      ))}
    </section>
  )
}

function Line({ org, canReserve, canReturn, line }: Access & { line: VisibleLine }) {
  const [action, choose] = useState<Action | null>(null)
  const [issueId, setIssue] = useState(line.lots[0]?.id)
  const [quantity, setQuantity] = useState("")
  const key = useRef<string | null>(null)
  const state = useModuleAction<ProductionResult>()
  const lot = line.lots.find((l) => l.id === issueId)
  const limits = {
    reserve: canReserve
      ? Math.min(line.freeMilli, line.requiredMilli - line.issuedMilli - line.reservedMilli)
      : 0,
    release: canReserve ? line.reservedMilli : 0,
    return: canReturn ? (lot?.available ?? 0) : 0,
  }
  const qty = (n: number) => formatQuantity(n, line.unit)
  const disabled = state.pending || state.ok
  return (
    <div className="grid min-w-0 gap-2 text-sm">
      <p className="font-medium">{line.name}</p>
      <dl className="grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-5">
        {(
          [
            ["Free at site", line.freeMilli],
            ["Reserved here", line.reservedMilli],
            ["Used", line.usedMilli],
            ["Returned", line.returnedMilli],
            ["In progress", line.wipMilli],
          ] as const
        ).map(([label, n]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>{qty(n)}</dd>
            {label === "In progress" && line.wipCents !== null && (
              <dd className="text-xs text-muted-foreground">
                {formatMoney(line.wipCents, line.currency)}
              </dd>
            )}
          </div>
        ))}
      </dl>
      {action ? (
        <div className="grid min-w-0 gap-3 rounded-lg bg-muted/40 p-3">
          {action === "return" && (
            <Choice
              label="Original issue"
              value={issueId}
              disabled={disabled}
              onChange={(e) => {
                setIssue(e.target.value)
                setQuantity("")
              }}
            >
              {line.lots.map((l, i) => (
                <option key={l.id} value={l.id}>
                  #{i + 1} · {l.createdAt.slice(0, 10)} · {qty(l.available)} left
                  {l.cents !== null && " · " + formatMoney(l.cents, line.currency)}
                </option>
              ))}
            </Choice>
          )}
          <Input
            label={labels[action] + " · " + line.name}
            inputMode="decimal"
            value={quantity}
            disabled={disabled}
            onChange={(e) => setQuantity(e.target.value)}
            hint={"Maximum: " + qty(limits[action])}
          />
          <div className="flex flex-wrap gap-2">
            <ConfirmButton
              disabled={disabled || !quantity.trim()}
              confirmation={{
                title: labels[action] + " · " + line.name + "?",
                description:
                  quantity +
                  " " +
                  line.unit +
                  " at " +
                  line.site +
                  ". " +
                  (action === "return"
                    ? "This puts unused material back in stock at its original issue cost."
                    : action === "reserve"
                      ? "Only this order can use the held units."
                      : "Other orders and sales can use this stock again."),
                confirmLabel: labels[action],
              }}
              onConfirm={() => {
                const command: MaterialCommand = {
                  action,
                  materialId: line.materialId,
                  revision: line.revision,
                  quantity,
                  key: (key.current ??= crypto.randomUUID()),
                  ...(action === "return" ? { issueId } : {}),
                }
                state.submit(() => moveMaterialAction(org, line.orderId, command))
              }}
            >
              {labels[action]}
            </ConfirmButton>
            <Button
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                choose(null)
                state.reset()
              }}
            >
              Cancel
            </Button>
          </div>
          <ErrorText>{state.formError ?? Object.values(state.errors)[0]}</ErrorText>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(Object.keys(labels) as Action[]).map(
            (a) =>
              limits[a] > 0 && (
                <Button
                  key={a}
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    choose(a)
                    setQuantity(String(limits[a] / 1000))
                  }}
                >
                  {labels[a]}
                </Button>
              ),
          )}
        </div>
      )}
    </div>
  )
}
