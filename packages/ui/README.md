# UI

Shared primitives and design tokens used by every module: `Button`, `Field`, `Select`, `DatePicker`, `ErrorText`, `Card`, `PageHeader`, `Dropdown*`, `Sheet*`, confirm and prompt dialogs, toasts, `friendlyError()` and `cn()`.

Built on Tailwind v4 and Radix primitives. Colors, radius and fonts are CSS variables in [`src/styles.css`](src/styles.css), with a `.dark` override. Rebrand by editing those.

```tsx
import { Button } from "@templates/ui/button"
import { Card, PageHeader } from "@templates/ui/card"
import { Field, Select } from "@templates/ui/form"
```

The starter shows every piece working at **Settings → UI kit** (`/settings/ui-kit`).

## Setup

Mount the dialog host and the toaster once, near the root:

```tsx
import { DialogsProvider } from "@templates/ui/confirm"
import { Toaster } from "@templates/ui/toast"

<DialogsProvider>{children}</DialogsProvider>
<Toaster />
```

## Confirm and prompt

Promise-based, so they read like `window.confirm` and `window.prompt`, but look like the app. Call them from any client code.

```tsx
import { confirm, prompt } from "@templates/ui/confirm"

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
import { toast } from "@templates/ui/toast"

toast.success("Invoice sent", { description: "INV-0042 is on its way." })
toast.warning("Stock is low")
toast.error(err) // any thrown value, shown in plain words
toast("Task archived", { action: { label: "Undo", onClick: restore } })
```

- Hovering or focusing a toast keeps it open. Errors stay 7 seconds, others 4, and `duration: 0` keeps a toast until it's closed.
- At most four show at once, and repeats of the same message collapse into one.
- `<Toaster />` also catches promise errors nobody handled, and tells people when they go offline and come back. Pass `catchUnhandled={false}` to turn that off.

## Friendly errors

```ts
import { friendlyError } from "@templates/ui/errors"

friendlyError(new TypeError("Failed to fetch")) // "You're offline. Check your connection and try again."
```

It turns network failures, Postgres codes (duplicate, still in use, conflicts, timeouts), server crashes and other technical text into sentences people can act on. Messages you wrote yourself pass through unchanged, so `throw new XError("This invoice is already paid.")` reads as is. `toast.error` and the starter's error pages use it.

## Select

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
- `NativeSelect` is still there for the rare place the browser's own control is wanted.

## DatePicker

The same calendar in every browser. It's a drop-in for `<input type="date">`, with values in `YYYY-MM-DD`:

```tsx
;<DatePicker name="dueOn" defaultValue="2026-11-20" min={today} />
```

- Props: `value`/`defaultValue`/`onChange`, `min`/`max`, `placeholder`, `clearable` (default true), `weekStartsOn` (Monday by default) and `locale`.
- Keyboard: arrows move a day or a week, Page Up/Down a month (with Shift, a year), Home/End the week, Enter picks, Escape closes.
- In the starter, `<Input type="date">` from `fields.tsx` renders it automatically.
