"use client"

import * as D from "@radix-ui/react-dialog"
import { TriangleAlert } from "lucide-react"
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { Button } from "./button"
import { cn } from "./cn"

/**
 * Confirm and prompt dialogs in the app's style, instead of the browser's
 * grey boxes. Both return a promise, so they read like the built-ins:
 *
 *   import { confirm, prompt } from "@templates/ui/confirm"
 *   if (await confirm({ title: "Delete this draft?", tone: "danger", confirmLabel: "Delete" })) …
 *   const reason = await prompt({ title: "Why are you cancelling?", label: "Reason" })
 *   if (reason) …   // null when they back out
 *
 * Mount <DialogsProvider> once near the root.
 */

export type ConfirmOptions = {
  title: string
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** "danger" for things that delete, void or can't be undone. */
  tone?: "default" | "danger"
}

export type PromptOptions = ConfirmOptions & {
  label?: string
  placeholder?: string
  defaultValue?: string
  /** Long answers get a text area. */
  multiline?: boolean
  /** An empty answer is refused (default true). */
  required?: boolean
  maxLength?: number
}

type Request =
  | { id: number; kind: "confirm"; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { id: number; kind: "prompt"; opts: PromptOptions; resolve: (v: string | null) => void }

// A module-level queue, like toasts: `confirm` and `prompt` work from any
// client code, and one <DialogsProvider> shows them one at a time.
let queue: Request[] = []
let nextId = 1
let hosts = 0
let returnFocus: HTMLElement | null = null
function enqueue(request: Request) {
  if (!queue.length) {
    const active = document.activeElement
    // A menu item disappears as soon as it is selected. Return to its trigger.
    const triggerId = active?.closest('[role="menu"]')?.getAttribute("aria-labelledby")
    returnFocus = triggerId
      ? document.getElementById(triggerId)
      : active instanceof HTMLElement
        ? active
        : null
  }
  queue = [...queue, request]
  emit()
}
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
// A plain string is split at its first question: "Delete X? It can't be undone."
// becomes a title and a description.
const asOpts = <T extends ConfirmOptions>(o: T | string): T => {
  if (typeof o !== "string") return o
  const i = o.indexOf("? ")
  return (i < 0 ? { title: o } : { title: o.slice(0, i + 1), description: o.slice(i + 2) }) as T
}
const plain = (o: ConfirmOptions) =>
  typeof o.description === "string" ? `${o.title}\n\n${o.description}` : o.title

const getQueue = () => queue
const noQueue: Request[] = []
const getNoQueue = () => noQueue

/** Asks a yes/no question in the app's style. Resolves true for yes. */
export function confirm(o: ConfirmOptions | string): Promise<boolean> {
  const opts = asOpts(o)
  // Without a provider mounted, fall back to the browser's dialog rather than hang.
  if (!hosts) return Promise.resolve(window.confirm(plain(opts)))
  return new Promise((resolve) => {
    enqueue({ id: nextId++, kind: "confirm", opts, resolve })
  })
}

// A rapid second activation must not enqueue a second copy of the same decision.
const awaitingDecision = new WeakSet<HTMLElement>()

async function decideOnce(
  source: HTMLElement,
  options: ConfirmOptions,
  action?: () => void | Promise<void>,
) {
  if (!source.isConnected || awaitingDecision.has(source)) return false
  awaitingDecision.add(source)
  try {
    if (!(await confirm(options)) || !source.isConnected || source.matches(":disabled"))
      return false
    if (action) await action()
    return true
  } finally {
    awaitingDecision.delete(source)
  }
}

/** Call after preventDefault and validation, before mutating or resetting the form. */
export function confirmForm(form: HTMLFormElement, options: ConfirmOptions) {
  return decideOnce(form, options)
}

type ConfirmButtonProps = Omit<ComponentProps<typeof Button>, "type" | "onClick"> & {
  confirmation: ConfirmOptions
  onConfirm: () => void | Promise<void>
}

/** A non-submit action. Keep the caller's existing pending state and error handling. */
export function ConfirmButton({ confirmation, onConfirm, ...props }: ConfirmButtonProps) {
  return (
    <Button
      {...props}
      type="button"
      onClick={(event) => decideOnce(event.currentTarget, confirmation, onConfirm)}
    />
  )
}

/** Asks for a short answer (a reason, a name). Resolves null when they back out. */
export function prompt(o: PromptOptions | string): Promise<string | null> {
  const opts = asOpts(o)
  if (!hosts) return Promise.resolve(window.prompt(plain(opts), opts.defaultValue))
  return new Promise((resolve) => {
    enqueue({ id: nextId++, kind: "prompt", opts, resolve })
  })
}

/** Shows confirm and prompt dialogs. Mount once near the root. */
export function DialogsProvider({ children }: { children?: ReactNode }) {
  const list = useSyncExternalStore(subscribe, getQueue, getNoQueue)
  useEffect(() => {
    hosts++
    return () => {
      if (--hosts === 0) {
        for (const request of queue) {
          if (request.kind === "confirm") request.resolve(false)
          else request.resolve(null)
        }
        queue = []
        returnFocus = null
      }
    }
  }, [])
  const current = list[0]
  const finish = (value: boolean | string | null) => {
    if (!current) return
    if (current.kind === "confirm") current.resolve(value === true || typeof value === "string")
    else current.resolve(typeof value === "string" ? value : null)
    queue = queue.filter((r) => r.id !== current.id)
    emit()
  }
  return (
    <>
      {children}
      {current && <DialogView key={current.id} req={current} onDone={finish} />}
    </>
  )
}

function DialogView({
  req,
  onDone,
}: {
  req: Request
  onDone: (v: boolean | string | null) => void
}) {
  const o = req.opts
  const p = req.kind === "prompt" ? (req.opts as PromptOptions) : null
  const placeholder = p?.placeholder || "Enter a response"
  const [value, setValue] = useState(p?.defaultValue ?? "")
  const [touched, setTouched] = useState(false)
  const inputId = useId()
  const confirmRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const required = p ? p.required !== false : false
  const empty = required && !value.trim()
  const danger = o.tone === "danger"

  // Radix registers the top layer in a passive effect. An immediate Escape
  // must not reach the payment / editor dialog underneath during that gap.
  useLayoutEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      onDone(null)
    }
    window.addEventListener("keydown", dismiss, true)
    return () => window.removeEventListener("keydown", dismiss, true)
  }, [onDone])

  const submit = () => {
    if (p) {
      setTouched(true)
      if (empty) return
      onDone(value.trim())
    } else onDone(true)
  }

  return (
    <D.Root open onOpenChange={(open) => !open && onDone(p ? null : false)}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[90] bg-black/40 motion-safe:animate-pop-in" />
        <D.Content
          role="alertdialog"
          // Without a description there's nothing extra to read out.
          {...(o.description ? {} : { "aria-describedby": undefined })}
          onCloseAutoFocus={(e) => {
            // Imperative dialogs have no Radix Trigger to restore focus to.
            e.preventDefault()
            if (!queue.length) {
              if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
              returnFocus = null
            }
          }}
          onOpenAutoFocus={(e) => {
            // Prompts focus their input (autoFocus). Confirms focus the safe
            // choice for dangerous actions, otherwise the confirm button.
            if (p) return
            e.preventDefault()
            ;(danger ? cancelRef : confirmRef).current?.focus()
          }}
          className="fixed top-1/2 left-1/2 z-[91] w-[calc(100vw-2rem)] max-w-md max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-background p-5 shadow-2xl outline-none motion-safe:animate-pop-in"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            className="grid grid-cols-1 gap-4"
          >
            <div className="flex gap-3">
              {danger && (
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-danger/10 text-danger"
                  aria-hidden
                >
                  <TriangleAlert className="size-4" />
                </span>
              )}
              <div className="grid min-w-0 gap-1.5">
                <D.Title className="text-base font-semibold">{o.title}</D.Title>
                {o.description && (
                  <D.Description asChild>
                    <div className="text-sm text-muted-foreground">{o.description}</div>
                  </D.Description>
                )}
              </div>
            </div>
            {p && (
              <div className="grid gap-1.5 text-sm">
                {p.label && (
                  <label htmlFor={inputId} className="font-medium">
                    {p.label}
                  </label>
                )}
                {p.multiline ? (
                  <textarea
                    id={inputId}
                    autoFocus
                    rows={3}
                    value={value}
                    maxLength={p.maxLength ?? 500}
                    placeholder={placeholder}
                    aria-invalid={touched && empty ? true : undefined}
                    onChange={(e) => setValue(e.target.value)}
                    onKeyDown={(e) => {
                      // Enter makes a new line; Cmd/Ctrl+Enter sends.
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault()
                        submit()
                      }
                    }}
                    className="rounded-md border bg-transparent px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-danger"
                  />
                ) : (
                  <input
                    id={inputId}
                    autoFocus
                    value={value}
                    maxLength={p.maxLength ?? 500}
                    placeholder={placeholder}
                    aria-invalid={touched && empty ? true : undefined}
                    onChange={(e) => setValue(e.target.value)}
                    className="h-9 rounded-md border bg-transparent px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-danger"
                  />
                )}
                {touched && empty && (
                  <span className="text-xs text-danger">This is needed to continue.</span>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onDone(p ? null : false)}
                className="min-h-9 h-auto max-w-full py-2"
                ref={cancelRef}
              >
                {o.cancelLabel ?? "Cancel"}
              </Button>
              <Button
                ref={confirmRef}
                type="submit"
                className={cn(
                  "min-h-9 h-auto max-w-full py-2",
                  danger && "bg-danger text-primary-foreground hover:opacity-90",
                )}
              >
                {o.confirmLabel ?? (danger ? "Yes, continue" : "Continue")}
              </Button>
            </div>
          </form>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

/** The same `confirm` and `prompt`, for code that prefers a hook. */
export function useDialogs() {
  return { confirm, prompt }
}
