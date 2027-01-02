# UI

Shared primitives and design tokens used by every module: `Button`, `Field`, `Select`, `DatePicker`, `DateRangePicker`, `DateTimePicker`, `ErrorText`, `Card`, `PageHeader`, `Dropdown*`, `Sheet*`, confirm and prompt dialogs, toasts, `friendlyError()` and `cn()`.

Built on Tailwind v4 and Radix primitives. Colors, radius and fonts are CSS variables in [`src/styles.css`](src/styles.css), with a `.dark` override. Rebrand by editing those.

```tsx
import { Button } from "@coredesk/ui/button"
import { Card, PageHeader } from "@coredesk/ui/card"
import { Field, Select } from "@coredesk/ui/form"
```

The starter shows every piece working at **Settings → UI kit** (`/settings/ui-kit`).

## Setup

Mount the dialog host, connection banner and toaster once near the root.

```tsx
import { DialogsProvider } from "@coredesk/ui/confirm"
import { ConnectionBanner } from "@coredesk/ui/connection-status"
import { Toaster } from "@coredesk/ui/toast"

;<>
  <DialogsProvider>{children}</DialogsProvider>
  <ConnectionBanner />
  <Toaster />
</>
```

## Connection status

Import `ConnectionPill` and `useConnection` from `@coredesk/ui/connection-status`. Put `<ConnectionPill />` in the Desk header to show **Slow connection**. `<ConnectionBanner />` appears on every page while offline and offers **Retry now**. The starter uses `--connection-height` to keep sticky controls below the banner. Outages of at least three seconds end with a **Back online** toast.

`useConnection()` returns `{ status, retryAt, retryNow }`. Status is `online`, `slow` or `offline`. The next offline check has a timestamp in milliseconds or `null` while unscheduled. Calling `retryNow()` checks reachability without resubmitting work. Show a warning when offline and let the server decide whether a save succeeds.

Subscribers share one monitor per tab. It measures time to first byte for same-origin requests and probes [GET /api/ping](../../apps/starter/src/app/api/ping/route.ts) while visible. The route needs no session and returns an uncached 204. Any HTTP response proves reachability.

## Record forms

Use [the shared fields](./src/form.tsx) and [action controls](./src/form-actions.tsx) for record entry. The [UI kit](../../apps/starter/src/components/ui-kit.tsx) includes a local preview with validation and reset. See [the product editor](../../apps/starter/src/components/inventory.tsx) for a complete save.

```tsx
import {
  ActionForm,
  FormActions,
  Input,
  SubmitButton,
  CancelButton,
  ErrorText,
} from "@coredesk/ui/form"

;<ActionForm pending={pending} errors={errors} noValidate onSubmit={handleSubmit}>
  <Input label="Name" name="name" defaultValue={initial.name} />
  <Input label="Due date" name="dueOn" type="date" />
  <ErrorText>{formError}</ErrorText>
  <FormActions>
    <SubmitButton>Save changes</SubmitButton>
    <CancelButton onClick={onCancel} />
  </FormActions>
</ActionForm>
```

- **Fields:** `Input` (also exported as `Field`), `Textarea`, `Choice` and `DateTimeField` look up server errors by `name`. For indexed lines, pass an explicit `error` such as `errors["lines.0.quantity"]`. Use `Labeled` for custom controls and forward its ID and description. The first invalid control receives focus after submission.
- **Submission:** Use [useModuleAction](../../apps/starter/src/components/use-module-action.ts) once per independent mutation. Call `preventDefault()` and capture form data before awaiting anything. Supply `submit(() => saveAction(input), onSuccess)`. Validation stays inline, unexpected request failures use the toaster and review requests go to Approvals instead of running the completion callback. The server must still check permissions, business scope, approval rules and duplicate writes.
- **Buttons:** The submit and cancel controls inherit pending state. Supply distinct submit values (e.g. `draft` and `submit`) and read `event.nativeEvent.submitter` when intent matters. Only the chosen action shows progress. After three seconds, `SubmitButton` switches from `pendingLabel` (default “Saving…”) to `slowLabel` (default “Still working…”). Use `useSlowPending(pending)` from `@coredesk/ui/form-actions` for the same timing on a custom transition. `CancelButton` never submits; close the dialog or use [EditorCancel](../../apps/starter/src/components/editor-cancel.tsx) for a standalone destination. Native server action forms may use `SubmitButton` directly.
- Keep GET filters as native forms. Only opt into `noValidate` with equivalent application validation. Preserve entered values on failure; reset or navigate on success.

## Confirm and prompt

Confirm once at the point an action commits money, stock, permissions, an approval, a published change or a destructive operation. Name the action and include identifying details such as the amount or the person affected. Avoid extra prompts for search, draft edits, ordinary saves and reversible line edits. Confirmation is a UI safeguard, not a replacement for server authorization, approval policies or idempotency.

Use `ConfirmButton` for a standalone action. It never submits a parent form. Keep the original pending and error handling in the caller.

```tsx
import { ConfirmButton } from "@coredesk/ui/confirm"

;<ConfirmButton
  disabled={pending}
  confirmation={{ title: "Archive this register?", confirmLabel: "Archive", tone: "danger" }}
  onConfirm={() => archive(register.id)}
>
  Archive
</ConfirmButton>
```

For forms, guard `onSubmit` (including Enter), **not** just the button. Capture the form and validate locally before asking. Only reset fields or start the mutation after acceptance.

```tsx
import { confirmForm } from "@coredesk/ui/confirm"

async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault()
  const form = event.currentTarget
  const data = new FormData(form)
  if (!(await confirmForm(form, { title: "Submit this bill?", confirmLabel: "Submit bill" })))
    return
  await submitBill(data)
}
```

Both helpers ignore repeated activations during a decision and skip actions whose controls have unmounted. For a controlled selection, capture the proposed value before awaiting `confirm` and keep the saved value on cancellation. A `prompt` collecting a reason already counts as confirmation; don't add another dialog.

```tsx
import { confirm, prompt } from "@coredesk/ui/confirm"

if (await confirm({ title: "Delete this draft?", tone: "danger", confirmLabel: "Delete" })) …

const reason = await prompt({ title: "Why are you cancelling?", label: "Reason", multiline: true })
if (reason) …   // null when they back out
```

- A plain string works too. `"Delete X? It can't be undone."` is split into a title and a description.
- `tone: "danger"` shows a warning icon and a red button, and focuses **Cancel** so Enter can't delete by accident.
- Prompts refuse an empty answer unless `required: false`. In a multiline prompt, Cmd/Ctrl+Enter sends.
- Several calls queue up and show one at a time. If no `DialogsProvider` is mounted, they fall back to the browser's dialogs instead of hanging.

## Toasts

```tsx
import { notifyAction, toast } from "@coredesk/ui/toast"

toast.success("Invoice sent", { description: "INV-0042 is on its way." })
toast.info("Copied", { description: "The link is on your clipboard." })
toast.warning("Stock is low")
toast.error(err) // any thrown value, shown in plain words
toast("Task archived", { action: { label: "Undo", onClick: restore } })

// Standalone server action: continue only after a confirmed success.
const result = await notifyAction(() => deleteContactAction(id), "Contact deleted")
if (result) router.refresh()
```

Use `notifyAction` for a standalone mutation that returns `{ ok: true }` or `{ ok: false, error }`. It returns the successful result or `null`, reports errors once, and lets navigation pass through. An explicit `warning` (such as an invoice finalized but not emailed) takes priority over a success `message` or the optional fallback label. Omit the label for silent routine changes.

Keep validation errors next to their fields. Do not follow a cancellation with an error or show the same outcome in both a toast and an inline message.

- Hovering or focusing a toast keeps it open. Errors stay 7 seconds, others 4, and `duration: 0` keeps a toast until it's closed.
- At most four show at once, and repeats with the same tone, title and description collapse into one.
- `<Toaster />` catches unhandled promise rejections. Pass `catchUnhandled={false}` to disable this handler. Connection monitoring runs independently.

## Friendly errors

```ts
import { friendlyError } from "@coredesk/ui/errors"

friendlyError(new TypeError("Failed to fetch")) // "You're offline. Check your connection and try again."
```

It turns network failures, Postgres codes (duplicate, still in use, conflicts, timeouts), server crashes and other technical text into sentences people can act on. Messages you wrote yourself pass through unchanged, so `throw new XError("This invoice is already paid.")` reads as is. `toast.error` and the starter's error pages use it.

## Dropdowns

Use the shared UI package for every dropdown. A menu runs actions, a select picks one value, and an editable select accepts suggestions or free text. They share [panel and row styles](./src/dropdown-styles.ts), not keyboard semantics. Try the fields under **Settings → UI kit**.

### Action menus

Use the [Dropdown components](./src/dropdown.tsx) for actions such as **+ New**, switching business or adding a form field. Give icon-only triggers a label. Only render authorized items; the server still checks permission.

```tsx
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@coredesk/ui/dropdown"

;<Dropdown>
  <DropdownTrigger asChild>
    <Button type="button">Actions</Button>
  </DropdownTrigger>
  <DropdownContent align="end">
    <DropdownItem onSelect={openEditor}>Edit</DropdownItem>
  </DropdownContent>
</Dropdown>
```

### Select

The app's own dropdown. It looks the same in every browser, and a search box appears when there are more than 8 options (or pass `searchable`). It's a drop-in for `<select>`:

```tsx
;<Select name="customerId" defaultValue={id} onChange={(e) => setId(e.target.value)}>
  <option value="">No customer</option>
  {customers.map((c) => (
    <option key={c.id} value={c.id}>
      {c.name}
    </option>
  ))}
</Select>
```

- It takes `<option>` children and gives `e.target.value` in `onChange`.
- It works controlled or uncontrolled.
- With a `name` it posts with forms (including plain GET filter forms in server components) and follows `form.reset()`.
- Keyboard: arrows, Home/End, typing to jump, Enter to pick, Escape to close.
- The list renders in a portal, so scrolling tables and cards don't clip it.
- Pass option elements directly (or map records to them). The picker reads their labels, values and disabled states before rendering.
- Use a visible label or `aria-label`. In starter forms, `Choice` also connects validation feedback to the trigger.

### Editable select

Use `editable` for suggestions like product or expense categories. Unlike a closed set of choices, the current text is the submitted value, even when no suggestion matches. Typing filters the list. Arrow keys and Enter pick a suggestion; Escape keeps the text.

```tsx
;<Select editable name="category" aria-label="Category" maxLength={60}>
  {categories.map((category) => (
    <option key={category}>{category}</option>
  ))}
</Select>
```

Keep menus and listboxes in this package rather than adding browser selects, datalists or one-off popup implementations in individual modules. See [regression checks](../../tests/integration/dropdowns.test.ts).

## DatePicker

Use [DatePicker](./src/date-picker.tsx) for every calendar, including filters and public forms. It posts a civil date (`YYYY-MM-DD`), never a timestamp. Choose the month directly or search the year list to enter birthdays and historical dates.

```tsx
;<DatePicker name="dueOn" defaultValue="2026-11-20" min={today} />
```

- Props: `value`/`defaultValue`/`onChange`, `min`/`max`, `placeholder`, `clearable` (default true), `weekStartsOn` (Monday by default) and `locale`.
- Keyboard: arrows move a day or a week, Page Up/Down a month (with Shift, a year), Home/End the week, Enter picks, Escape closes.
- In the starter, `<Input type="date">` from [form.tsx](./src/form.tsx) renders it automatically. Use state for linked fields. The change event provides the name and value, not an HTML input or a form reference.
- Place [CalendarProvider](./src/calendar-context.tsx) around a business workspace to use the business time zone for **Today**. Without a provider the calendar uses the browser day. An explicit `today` overrides either, as on the public booking page.
- Limits are inclusive. Opening and navigating the calendar keeps focus inside them. Pass `clearable={false}` for dates that must stay selected. The owning module still validates submitted data.

### Date range

Use `DateRangePicker` from the same import for paired From/To filters. Pick two days in either order, or pick the same day twice. After the first pick, **From only** and **To only** commit an open-ended filter. Escape or clicking outside discards an unfinished selection. **Clear** empties both dates.

```tsx
;<DateRangePicker aria-label="Date range" defaultValue={{ from: "2026-11-01", to: "2026-11-30" }} />
```

The visible field posts two values named `from` and `to`; override them with `fromName` and `toName`. Controlled usage takes `value` and `onChange` with the same `{ from, to }` shape. Each endpoint is a civil date or an empty string. The same keyboard controls, limits, business day and form reset behavior apply.

### Date and time

Use [DateTimePicker](./src/date-time-picker.tsx) for local timestamps, or `DateTimeField` for a labeled starter field. It pairs the same calendar with a time input and posts one `YYYY-MM-DDTHH:mm` value without converting to UTC. Clearing the date clears the time. A partial entry fails validation rather than silently defaulting to now. Time-only fields do not need a calendar.

```tsx
;<DateTimePicker id="starts-at" name="startsAt" label="From" />
```

Try these examples in **Settings → UI kit**. [Calendar checks](../../tests/integration/calendar.test.ts) · [Shared-control guard](../../tests/integration/dropdowns.test.ts)

## Loading, empty and error states

Use the [shared states](./src/states.tsx) from server pages or client components. Try them in **Settings → UI kit**. They show different outcomes: an unfinished read, a successful read with no data, or a failed read. Don’t turn a failure into an empty list.

```tsx
import { EmptyState, ErrorState, LoadingState } from "@coredesk/ui/states"

if (pending) return <LoadingState layout="rows" label="Loading products…" />
if (failed) return <ErrorState title="Couldn’t load products" onRetry={reload} />
if (!products.length) {
  return <EmptyState title="No products yet." actions={canManage && newProductButton} />
}
```

- **Loading:** `page` is the workspace fallback. Use `rows`, `updates`, `form` or `slots` for smaller regions. One status announces the group; individual skeletons are decorative and stop pulsing with reduced motion.
- **Empty:** supply a useful title and optional description, icon and actions. Use `compact` for secondary sections. Keep permission checks in the caller and don’t offer a setup action that the current role can’t use.
- **Lists:** supply `empty` and optional `emptyDescription` for an unfiltered register. Declare external date or tab filter keys with `extraFilters` so Clear filters resets those too. Omit sort and document-kind keys to keep context. Out-of-range pages offer a return to page one.
- **Errors:** provide `onRetry` from a client component for a failed read, not a submit action. Keep inline field errors, business-rule refusals and confirmations separate. The [booking forms](../../apps/starter/src/components/booking-times.tsx) discard late results when the selected day changes.

## Modals and drawers

Use [ModalContent and DrawerContent](./src/sheet.tsx) for short focused tasks and record details, respectively. Both have an accessible title, a close button, a scrolling body and an optional fixed footer. Try both in **Settings → UI kit**.

```tsx
import {
  Dialog,
  DialogTrigger,
  ModalContent,
  Sheet,
  SheetTrigger,
  DrawerContent,
} from "@coredesk/ui/sheet"

;<Dialog>
  <DialogTrigger asChild>
    <Button>New customer</Button>
  </DialogTrigger>
  <ModalContent title="New customer" busy={pending}>
    {form}
  </ModalContent>
</Dialog>

;<Sheet>
  <SheetTrigger asChild>
    <Button>Quick view</Button>
  </SheetTrigger>
  <DrawerContent
    title={product.name}
    description="Inventory"
    dismissOnOutsideClick
    footer={actions}
  >
    {details}
  </DrawerContent>
</Sheet>
```

- Form panels ignore backdrop clicks. Opt in to `dismissOnOutsideClick` for previews. Pass `busy` during writes and disable any custom Cancel/Save controls too. A nested open picker handles Escape first.
- Triggers restore keyboard focus automatically. For controlled panels opened from several buttons, pass `returnFocus={() => trigger.current}`. Keep confirmations in the [confirmation provider](./src/confirm.tsx).
- [RecordTable](../../apps/starter/src/components/record-table.tsx) previews only the cells passed by the server, including secondary columns. Hiding a column is not authorization. Its first row link is the full-page destination.
- For supported registers, pass `editor={canManage ? "product" : undefined}` or `editor={canWrite ? "customer" : undefined}`. [The loader](../../apps/starter/src/app/actions/quick-create.ts) checks the business, module and permissions before sending form data. Reuse the same loaders and domain actions as full-page editors; never trust the client’s editor kind as permission.

## Data tables

Use [DataTable](./src/data-table.tsx) for browsable records. The starter's [RecordTable](../../apps/starter/src/components/record-table.tsx) handles Next navigation, refresh and selection reset. Try the working [UI kit example](../../apps/starter/src/app/(app)/settings/ui-kit/page.tsx) under Settings → UI kit. Keep document line editors, receipts, permission matrices and printable reports purpose-built.

```tsx
;<RecordTable
  label="Products"
  scope={orgId}
  page={page}
  pageSize={pageSize}
  total={total}
  search="Name or SKU…"
  columns={[
    { key: "name", label: "Product", sortable: true },
    { key: "sku", label: "SKU", secondary: true },
  ]}
  rows={rows.map((p) => ({
    id: p.id,
    label: p.name,
    cells: { name: p.name, sku: p.sku },
    links: [{ label: "Open product", href: `/inventory/${p.id}` }],
  }))}
/>
```

- **Queries:** Search and filters submit together. Sorting cycles through `sort=name`, `sort=-name` and the module default. Changing the query resets the page, not unrelated URL parameters. Scope, filter and sort before pagination. Use [tableOrder or tableWindow](../db/src/table.ts) with an explicit key map and stable ID tie-breaker. Use [calculatedPage](../../apps/starter/src/lib/table.ts) only for complete, authorized result sets.
- **Columns:** Always show the first column. Mark optional phone columns `secondary` and numbers `numeric`. Visibility preferences are browser-local, separate for narrow and wide layouts. Omit unauthorized columns, their cells, sort keys and links on the server; hiding a column is not access control.
- **Actions:** Supply `actions` only for operations allowed on every displayed row. The same handler gets one row ID or the selected IDs on the current page. The table confirms once and shows the result. Recheck the business, module, permissions, IDs and current record state on the server. Keep approval workflows intact. See [Inventory](../../apps/starter/src/app/(app)/inventory/page.tsx) and [its server action](../../apps/starter/src/app/actions/inventory.ts).
- **Exports:** `exportUrl` receives a comma-separated `ids` parameter. Validate the selection, intersect it with the authorized filters, and reject malformed requests rather than exporting everything. See [Customers](../../apps/starter/src/app/(app)/customers/export/route.ts).

## Record details

Use [RecordDetail](../../apps/starter/src/components/record-detail.tsx) below the page header **after** the module has authorized the user and loaded the record for the current business. Keep the title and record-level actions above it. The children are the Overview; pass either an authorized activity panel or dated business events.

```tsx
;<RecordDetail type="product" id={product.id} activity={<MovementList rows={movements} />}>
  <StockSummary product={product} />
</RecordDetail>
```

- [RecordTabs](./src/record-tabs.tsx) is a controlled component. [RecordSections](../../apps/starter/src/components/record-sections.tsx) binds it to `?tab=activity`, `?tab=attachments` or `?tab=history`. Overview is the default for missing or unavailable tabs. Arrow keys, Home and End switch tabs. Panels stay mounted so switching does not reset editors.
- **Activity** is the module's work, such as stock movements or comments. **History** requires audit read permission and shows up to 50 recorded changes for this business, target type and ID. It is not a reconstruction of every change. No IPs or raw metadata are passed to the panel.
- **Attachments** requires Files and access to the linked record. It shows the latest 100 files and uses existing upload and deletion rights. Register new types and their row-level conditions in [record access](../../apps/starter/src/lib/record-access.ts); use the same conditions for list/search and API access. Keep the attachment namespace separate when modules share a table.
- Never pass a restricted panel to the client, even if hidden. See [Inventory](../../apps/starter/src/app/(app)/inventory/[id]/page.tsx) and [access tests](../../tests/integration/record-detail.test.ts).

## Status and workflow

[StatusBadge](./src/status-badge.tsx) pairs text with an icon and tone. In the starter, use [BusinessStatus](../../apps/starter/src/components/business-status.tsx) with an existing domain label. It maps common codes to tones and supports an explicit override, e.g. a bill approved for payment is still **To pay**. Priority, tags, filters and action controls are separate concepts.

[WorkflowStepper](./src/workflow-stepper.tsx) takes ordered steps, each with a label, state and optional detail. It is read-only. Wide containers show a horizontal path; narrow containers use a keyboard-operable disclosure. Detailed approval trails stay vertical.

```tsx
import { WorkflowStepper } from "@coredesk/ui/workflow-stepper"

const example = (
  <WorkflowStepper
    steps={[
      { label: "Draft", state: "complete" },
      { label: "Pending approval", state: "waiting" },
      { label: "Approved", state: "upcoming" },
      { label: "Completed", state: "upcoming" },
    ]}
  />
)
```

- For a record, pass `workflow` to [RecordDetail](../../apps/starter/src/components/record-detail.tsx). Map the authorized document in [record workflows](../../apps/starter/src/lib/record-workflows.ts); do not assume all modules use the example path. Omit the stepper when there is no ordered process.
- Use one `current` or `waiting` step, or end the path with `stopped` or `rejected`. A fully complete path marks its last step. Use `skipped` in a reviewer list for steps no longer needed. Never promote an optional intermediate step to complete just because the record has reached a later state.
- Keep decisions in existing permission-checked actions. The [approval trail](../../apps/starter/src/components/approvals.tsx) uses the request snapshot, actual decisions and eligible reviewers. The workflow shows progress, not a replacement for Activity or audit History. See **Settings → UI kit** for examples.

## Business document printing

- In the starter, use **Print / PDF** on an invoice, quote, sales order, purchase order, POS sale or shift. The standalone preview has separate **Print** and **Download PDF** actions. Checkout's **Print receipt** opens the same preview and prints once after fonts and images load. Choose the correct paper in the printer dialog; downloaded receipts use an 80 mm roll and other downloads use A4.
- Owners and admins configure **Settings → Features → Document branding**. The display name and contact details override invoice defaults when filled. Receipt header text and module footers remain; the shared footer follows the module footer. This is **public-facing** content on shared quotes and invoices. A PNG/JPEG is flattened onto white and stored as a small inline JPEG. Branding is read at preview time, not frozen when a transaction is made.
- To add a kind, map authorized service results to [BusinessDocument](../../apps/starter/src/lib/documents.ts) with display fields only. Use stored monetary amounts, currency, status and the relevant warning for non-final documents. Do not pass raw records, internal identifiers, tokens or private notes to a renderer. Register the module, permission and scoped lookup in [printRecord](../../apps/starter/src/lib/print-record.ts) and the path in [DocumentLink](../../apps/starter/src/components/document-link.tsx). Private previews are outside the Desk layout. Only the existing invoice/quote token route supports sharing.
- [DocumentPaper and DocumentPreview](../../apps/starter/src/components/document-paper.tsx) render HTML and [the lazy PDF renderer](../../apps/starter/src/lib/document-pdf.ts) consumes the same projection. Downloads run locally in the browser. Use **Print → Save as PDF** for text outside the embedded Roboto font’s character set. See [integration coverage](../../tests/integration/document-print.test.ts).

## Excel and CSV

- **Customers**, **Inventory → Products & stock** and **POS → Setup → Items without stock tracking** have matching templates, previews and imports for users with create/manage access. Choose **Import** to download a template. Use a single worksheet or UTF-8 CSV, one header, up to 250 records and 512 KB. Keep identifiers (SKU, phone, barcode) as text and use a decimal point for prices. Paste formula results as values.
- Import adds records only. An invalid or duplicate row blocks the entire batch. Checks compare customer names and nonblank emails, or SKUs and nonblank barcodes within the destination catalog, ignoring case. The preview shows the source row to correct. To retry, select the corrected file. Product imports never post inventory movements. Customer ownership and creation dates are not copied. POS prices must use the till currency.
- Use [ExportMenu](./src/export-menu.tsx) with a scoped URL. CSV remains the default; Excel appends `format=xlsx`. Pass `exportUrl` to [DataTable](./src/data-table.tsx) only when the route supports selected IDs. Validate them with [exportSelection](../../apps/starter/src/lib/spreadsheet-export.ts) and intersect them with the same filters as the list. Keep authorization in the route, not the menu. Downloads use the existing report limits, not just the visible page.
- To extend imports, define headings in [the sheet definitions](../../apps/starter/src/lib/spreadsheet.ts), add a permission-checked template endpoint, and map cells through the module schema and [transactional importer](../../apps/starter/src/lib/spreadsheet-import.ts). Reuse the [import dialog](../../apps/starter/src/components/spreadsheet-import.tsx) with the business ID. The [file reader](../../apps/starter/src/lib/read-spreadsheet.ts) runs locally. The server checks the cells and current permissions again on confirmation. Keep approval-controlled transactions out of master-data imports.

## Custom fields

- **Settings → Custom fields** lets people with organization update permission configure customers, inventory products and untracked POS items independently. Only enabled modules appear. Record readers can see these values and record editors can change them. Do not put secrets here.
- Choose text, number, date, dropdown or Yes / No. Mark a field required to check it the next time a record is created or edited. Existing records are not backfilled. Each business can have 20 active fields per record type and 50 including archived ones. Rename, reorder or add dropdown choices without discarding answers. Archive to hide a field from forms, records and exports; restore to bring the answers back.
- Download a fresh Excel or CSV template after changing fields. Keep the `field:Label` headings, use plain text in YYYY-MM-DD format for dates, exact dropdown choices, and Yes or No for boolean fields. When moving a POS good into inventory, enter the product fields separately. The original POS answers stay with the catalog item.
- Apply [migration 0042](../db/drizzle/0042_custom_fields.sql) before deploying the starter. To add another record type, extend [the field definitions](../../apps/starter/src/lib/custom-fields.ts) and [storage](../db/src/schema/custom-fields.ts) with an organization-scoped parent key. Load [recordFields](../../apps/starter/src/lib/custom-record.ts) after authorizing the parent. Render [CustomFields and CustomDetails](../../apps/starter/src/components/custom-fields.tsx), pass the original business and revisions with the submission, and run `fieldWriter` inside the parent transaction. Include quick create, setup, conversions and imports, not just the main form. Keep the values out of public projections and audit only the changed field IDs.
