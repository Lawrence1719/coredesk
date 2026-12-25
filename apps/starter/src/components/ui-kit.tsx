"use client"

import { Button } from "@templates/ui/button"
import { useCalendarDay } from "@templates/ui/calendar-context"
import { Card } from "@templates/ui/card"
import { ConfirmButton, confirm, prompt } from "@templates/ui/confirm"
import { DatePicker, DateRangePicker } from "@templates/ui/date-picker"
import { DateTimePicker } from "@templates/ui/date-time-picker"
import { friendlyError } from "@templates/ui/errors"
import {
  ActionForm,
  CancelButton,
  Choice,
  FormActions,
  Input,
  Select,
  SubmitButton,
} from "@templates/ui/form"
import {
  Dialog,
  DialogClose,
  DialogTrigger,
  DrawerContent,
  ModalContent,
  Sheet,
  SheetTrigger,
} from "@templates/ui/sheet"
import { EmptyState, ErrorState, LoadingState } from "@templates/ui/states"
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

function SampleForm() {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState("")
  return (
    <ActionForm
      errors={errors}
      className="grid gap-4"
      noValidate
      onReset={() => {
        setErrors({})
        setPreview("")
      }}
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const name = String(data.get("product") ?? "").trim()
        const quantity = Number(data.get("quantity"))
        const issues: Record<string, string> = {}
        if (!name) issues.product = "Enter a product name."
        if (!Number.isSafeInteger(quantity) || quantity <= 0)
          issues.quantity = "Enter a whole number greater than zero."
        setErrors(issues)
        setPreview(Object.keys(issues).length ? "" : `${name} · ${quantity} ${data.get("unit")}`)
      }}
    >
      <Input name="product" label="Product name" placeholder="Coffee beans" maxLength={80} />
      <div className="grid grid-cols-2 gap-3">
        <Input name="quantity" label="Quantity" inputMode="numeric" placeholder="12" />
        <Choice label="Unit" name="unit" defaultValue="bags">
          <option value="bags">Bags</option>
          <option value="boxes">Boxes</option>
        </Choice>
      </div>
      <FormActions>
        <SubmitButton>Preview item</SubmitButton>
        <CancelButton onClick={(e) => e.currentTarget.form?.reset()}>Reset</CancelButton>
      </FormActions>
      {preview && <output className="text-sm font-medium">{preview}</output>}
    </ActionForm>
  )
}

function StateExamples() {
  const [mode, setMode] = useState<"Loading" | "Empty" | "Error" | "Ready">("Empty")
  return (
    <Section
      title="Loading, empty and error states"
      note="Preview a list before it loads, when it’s empty or when a request fails. Try again restores sample data."
    >
      <div className="flex flex-wrap gap-2">
        {(["Loading", "Empty", "Error"] as const).map((choice) => (
          <Button
            key={choice}
            size="sm"
            type="button"
            aria-pressed={mode === choice}
            variant={mode === choice ? "primary" : "ghost"}
            onClick={() => setMode(choice)}
          >
            {choice}
          </Button>
        ))}
      </div>
      <div className="border-t">
        {mode === "Loading" ? (
          <LoadingState label="Loading sample stock…" layout="updates" />
        ) : mode === "Empty" ? (
          <EmptyState
            title="No products yet"
            description="Add a product to start tracking stock and prices."
          />
        ) : mode === "Error" ? (
          <ErrorState
            title="Couldn’t load sample stock"
            description="Check your connection and try again."
            onRetry={() => setMode("Ready")}
          />
        ) : (
          <p role="status" className="flex justify-between py-5 text-sm">
            Coffee beans <span>24 in stock</span>
          </p>
        )}
      </div>
    </Section>
  )
}

export function UiKit() {
  const [answer, setAnswer] = useState<string>("Nothing asked yet.")
  const [country, setCountry] = useState("Philippines")
  const [size, setSize] = useState("m")
  const [day, setDay] = useState("")
  const today = useCalendarDay()

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <StateExamples />
      <Section
        title="Form controls"
        note="Submit an empty form to see field errors. This preview doesn’t change stock."
      >
        <SampleForm />
      </Section>
      <Section
        title="Confirm and prompt"
        note="Promise-based, like window.confirm, in the app's style. Danger actions focus Cancel."
      >
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            variant="ghost"
            confirmation={{ title: "Send the weekly report now?", confirmLabel: "Send report" }}
            onConfirm={() => setAnswer("Confirmed.")}
          >
            Simple confirm
          </ConfirmButton>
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
        title="Modals and drawers"
        note="Keep a short task in a modal. Use a drawer to inspect a record alongside its list."
      >
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost">Open modal</Button>
            </DialogTrigger>
            <ModalContent title="Try a form" description="This sample won’t change your records.">
              <SampleForm />
            </ModalContent>
          </Dialog>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost">Open drawer</Button>
            </SheetTrigger>
            <DrawerContent
              title="Sample product"
              description="Inventory"
              dismissOnOutsideClick
              footer={
                <div className="flex justify-end">
                  <DialogClose asChild>
                    <Button>Done</Button>
                  </DialogClose>
                </div>
              }
            >
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <dt>SKU</dt>
                <dd className="text-right font-mono">CF-101</dd>
                <dt>On hand</dt>
                <dd className="text-right">12 bags</dd>
              </dl>
            </DrawerContent>
          </Sheet>
        </div>
      </Section>

      <Section title="Dropdown" note="Choose a value, search longer lists, or type a new category.">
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
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Category (editable)</span>
            <Select editable name="category" placeholder="Choose or type a category">
              <option>Supplies</option>
              <option>Travel</option>
              <option>Utilities</option>
            </Select>
          </label>
        </div>
        <p className="text-sm text-muted-foreground">
          Picked: {country}, size {size.toUpperCase()}
        </p>
      </Section>

      <Section
        title="Date picker"
        note="Choose a month and year, or use arrow keys to move between days."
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
        <div className="grid gap-1.5 text-sm">
          <label className="font-medium" htmlFor="demo-range">
            Date range
          </label>
          <DateRangePicker id="demo-range" className="w-full sm:w-64" />
        </div>
        <div className="grid gap-1.5 text-sm">
          <label className="font-medium" htmlFor="demo-date-time">
            Date and time
          </label>
          <DateTimePicker id="demo-date-time" label="Appointment" />
        </div>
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
