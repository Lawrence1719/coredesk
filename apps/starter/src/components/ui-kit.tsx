"use client"

import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { confirm, prompt } from "@templates/ui/confirm"
import { DatePicker } from "@templates/ui/date-picker"
import { friendlyError } from "@templates/ui/errors"
import { Select } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { type ReactNode, useState } from "react"

const COUNTRIES = [
  "Australia",
  "Canada",
  "Germany",
  "Indonesia",
  "Japan",
  "Malaysia",
  "New Zealand",
  "Philippines",
  "Singapore",
  "Thailand",
  "United Kingdom",
  "United States",
  "Vietnam",
]

// Raw errors as code sees them, next to what people are shown instead.
const SAMPLES: { label: string; error: unknown }[] = [
  { label: "Dropped connection", error: new TypeError("Failed to fetch") },
  {
    label: "Duplicate (Postgres 23505)",
    error: Object.assign(new Error('duplicate key value violates unique constraint "sku_org_uq"'), {
      code: "23505",
    }),
  },
  {
    label: "Still in use (Postgres 23503)",
    error: Object.assign(new Error("update or delete on table violates foreign key constraint"), {
      code: "23503",
    }),
  },
  {
    label: "Server crash",
    error: Object.assign(new Error("An error occurred in the Server Components render."), {
      digest: "2841193756",
    }),
  },
  { label: "Our own message", error: new Error("This invoice is already paid.") },
]

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <Card className="grid content-start gap-4">
      <div className="grid gap-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {children}
    </Card>
  )
}

export function UiKit() {
  const [answer, setAnswer] = useState<string>("Nothing asked yet.")
  const [country, setCountry] = useState("Philippines")
  const [size, setSize] = useState("m")
  const [day, setDay] = useState("")
  const today = new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(new Date())

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Section
        title="Confirm and prompt"
        note="Promise-based, like window.confirm, in the app's style. Danger actions focus Cancel."
      >
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={async () =>
              setAnswer(
                (await confirm("Send the weekly report now?")) ? "Confirmed." : "Backed out.",
              )
            }
          >
            Simple confirm
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              const ok = await confirm({
                title: "Delete this supplier?",
                description: "Their bills stay on record. This can't be undone.",
                tone: "danger",
                confirmLabel: "Delete",
              })
              setAnswer(ok ? "Deleted (pretend)." : "Kept.")
              if (ok) toast.success("Supplier deleted")
            }}
          >
            Danger confirm
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              const reason = await prompt({
                title: "Why are you cancelling this order?",
                label: "Reason",
                placeholder: "Customer changed their mind…",
                multiline: true,
                tone: "danger",
                confirmLabel: "Cancel order",
                cancelLabel: "Keep it",
              })
              setAnswer(reason === null ? "Backed out." : `Reason: ${reason}`)
            }}
          >
            Ask for a reason
          </Button>
        </div>
        <p className="text-sm" aria-live="polite">
          {answer}
        </p>
      </Section>

      <Section
        title="Toasts"
        note="Short notes in the corner. Hover to keep one open. Errors stay longer and use plain words."
      >
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={() =>
              toast.success("Invoice sent", {
                description: "INV-0042 is on its way to Dairy Fresh Co.",
              })
            }
          >
            Success
          </Button>
          <Button
            variant="ghost"
            onClick={() => toast.info("Copied", { description: "The link is on your clipboard." })}
          >
            Info
          </Button>
          <Button
            variant="ghost"
            onClick={() => toast.warning("Stock is low", { description: "Oat milk has 3 left." })}
          >
            Warning
          </Button>
          <Button variant="ghost" onClick={() => toast.error(new TypeError("Failed to fetch"))}>
            Error
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              toast("Task archived", {
                action: { label: "Undo", onClick: () => toast.success("Task restored") },
              })
            }
          >
            With undo
          </Button>
        </div>
      </Section>

      <Section
        title="Dropdown"
        note="Same look in every browser. Searchable when the list is long. Posts with forms like a select."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Country (searchable)</span>
            <Select
              name="country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full"
            >
              {COUNTRIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Size</span>
            <Select value={size} onChange={(e) => setSize(e.target.value)} className="w-full">
              <option value="s">Small</option>
              <option value="m">Medium</option>
              <option value="l">Large</option>
              <option value="xl" disabled>
                Extra large (sold out)
              </option>
            </Select>
          </label>
        </div>
        <p className="text-sm text-muted-foreground">
          Picked: {country}, size {size.toUpperCase()}
        </p>
      </Section>

      <Section
        title="Date picker"
        note="Arrows move days, Page Up/Down months. Values are YYYY-MM-DD, like the browser's date input."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Any day</span>
            <DatePicker value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">From today on</span>
            <DatePicker min={today} placeholder="Delivery date" />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">Value: {day || "empty"}</p>
      </Section>

      <Section
        title="Friendly errors"
        note="friendlyError() turns what code throws into something people can act on. Our own messages pass through."
      >
        <dl className="grid gap-3 text-sm">
          {SAMPLES.map((s) => (
            <div key={s.label} className="grid gap-0.5 border-b pb-3 last:border-0 last:pb-0">
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd>{friendlyError(s.error)}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  )
}
