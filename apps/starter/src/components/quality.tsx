"use client"

import type { QualityCommand, QualityRow } from "@templates/production"
import { formatMoney, formatQuantity } from "@templates/production/definitions"
import { Card } from "@templates/ui/card"
import { ConfirmButton } from "@templates/ui/confirm"
import { Choice, ErrorText, Input } from "@templates/ui/form"
import Link from "next/link"
import { useState } from "react"
import { type ProductionResult, recordQualityAction } from "@/app/actions/production"
import { useModuleAction } from "./use-module-action"

const stage = {
  hold: "Awaiting inspection",
  repair: "Awaiting reinspection",
  pass: "Ready for receipt",
  rework: "Rework needed",
  reject: "Awaiting disposal",
  receive: "Received",
  dispose: "Disposed",
}
const actions = {
  pass: ["Pass", "The receiver can now post these units to Inventory."],
  rework: [
    "Send for rework",
    "The operator must repair these units and send them back for inspection.",
  ],
  reject: ["Reject", "These units will stay on hold until disposal is recorded."],
  repair: ["Submit for reinspection", "Record the repair without consuming another set of inputs."],
  dispose: [
    "Record disposal",
    "These units will count as scrap. Make replacements or close the order short.",
  ],
  receive: ["Receive into stock", "These units will become available in Inventory."],
} as const
type Rights = { inspect: boolean; work: boolean; dispose: boolean; receive: boolean }
export function QualityBatch({
  row,
  org,
  rights,
  enabled,
}: {
  row: Omit<QualityRow, "costCents" | "balanceCents"> & {
    balanceCents: number | null
    costCents?: undefined
  }
  org: string
  rights: Rights
  enabled: boolean
}) {
  const inspection = row.kind === "hold" || row.kind === "repair"
  const fixed = row.kind === "pass" ? "receive" : row.kind === "reject" ? "dispose" : "repair"
  const allowed = inspection
    ? row.independent && rights.inspect
    : rights[fixed === "repair" ? "work" : fixed]
  const [decision, setDecision] = useState<QualityCommand["action"]>("pass")
  const action = inspection ? decision : fixed
  const [quantity, setQuantity] = useState(String(row.available / 1000))
  const [note, setNote] = useState("")
  const [minutes, setMinutes] = useState("0")
  const [key] = useState(() => crypto.randomUUID())
  const state = useModuleAction<ProductionResult>()
  const [label, description] = actions[action]
  return (
    <Card className="grid min-w-0 gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold wrap-anywhere">
            <Link className="hover:underline" href={"/production/work-orders/" + row.orderId}>
              {row.number} · {row.name}
            </Link>
          </h2>
          <p className="text-sm text-muted-foreground">
            {row.site} · Batch {row.completionId.slice(0, 8)} · {row.actor}
          </p>
        </div>
        <div className="sm:text-right">
          <p className="font-medium tabular-nums">{formatQuantity(row.available, row.unit)}</p>
          <p className="text-sm text-muted-foreground">
            {stage[row.kind]}
            {row.balanceCents !== null && " · " + formatMoney(row.balanceCents, row.currency)}
          </p>
        </div>
      </div>
      <div className="grid gap-1 border-t pt-3 text-sm wrap-anywhere">
        <p>
          <span className="text-muted-foreground">Standard: </span>
          {row.standard}
        </p>
        {row.note && (
          <p>
            <span className="text-muted-foreground">Last note: </span>
            {row.note}
          </p>
        )}
      </div>
      {enabled &&
        (allowed ? (
          <>
            <div className="grid items-start gap-3 sm:grid-cols-4">
              {inspection && (
                <Choice
                  label="Decision"
                  value={decision}
                  onChange={(e) => setDecision(e.target.value as QualityCommand["action"])}
                >
                  <option value="pass">Pass</option>
                  <option value="rework">Rework</option>
                  <option value="reject">Reject</option>
                </Choice>
              )}
              <Input
                label={"Quantity (" + row.unit + ")"}
                value={quantity}
                inputMode="decimal"
                onChange={(e) => setQuantity(e.target.value)}
              />
              {action === "repair" && (
                <Input
                  label="Labor minutes"
                  type="number"
                  min={0}
                  max={100000}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              )}
              <div
                className={
                  action === "receive" || action === "dispose" ? "sm:col-span-3" : "sm:col-span-2"
                }
              >
                <Input
                  label={
                    inspection
                      ? "Findings"
                      : action === "repair"
                        ? "Repair performed"
                        : action === "receive"
                          ? "Receipt note (optional)"
                          : "Disposal reason"
                  }
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ConfirmButton
                disabled={
                  state.pending ||
                  state.ok ||
                  !quantity.trim() ||
                  (action !== "receive" && !note.trim()) ||
                  (action === "repair" && !minutes)
                }
                confirmation={{
                  title: label + "?",
                  description: row.number + " · " + quantity + " " + row.unit + ". " + description,
                  confirmLabel: label,
                  tone: action === "dispose" || action === "reject" ? "danger" : undefined,
                }}
                onConfirm={() =>
                  state.submit(() =>
                    recordQualityAction(org, {
                      sourceId: row.id,
                      revision: row.revision,
                      key,
                      action,
                      quantity,
                      note,
                      minutes: action === "repair" ? Number(minutes) : 0,
                    }),
                  )
                }
              >
                {label}
              </ConfirmButton>
              <ErrorText>{state.formError ?? Object.values(state.errors)[0]}</ErrorText>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {inspection && !row.independent
              ? "Another inspector must review your work."
              : "Waiting for someone with permission to " +
                (inspection ? "inspect this batch" : label.toLowerCase()) +
                "."}
          </p>
        ))}
    </Card>
  )
}
