"use client"

import * as D from "@radix-ui/react-dialog"
import { TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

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
    queue = [...queue, { id: nextId++, kind: "confirm", opts, resolve }]
    emit()
  })
}

/** Asks for a short answer (a reason, a name). Resolves null when they back out. */
export function prompt(o: PromptOptions | string): Promise<string | null> {
  const opts = asOpts(o)
  if (!hosts) return Promise.resolve(window.prompt(plain(opts), opts.defaultValue))
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, kind: "prompt", opts, resolve }]
    emit()
  })
}

/** Shows confirm and prompt dialogs. Mount once near the root. */
export function DialogsProvider({ children }: { children?: ReactNode }) {
  const list = useSyncExternalStore(subscribe, getQueue, getNoQueue)
  useEffect(() => {
    hosts++
    return () => {
      hosts--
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
  const [value, setValue] = useState(p?.defaultValue ?? "")
  const [touched, setTouched] = useState(false)
  const inputId = useId()
  const confirmRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const required = p ? p.required !== false : false
  const empty = required && !value.trim()
  const danger = o.tone === "danger"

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
          onOpenAutoFocus={(e) => {
            // Prompts focus their input (autoFocus). Confirms focus the safe
            // choice for dangerous actions, otherwise the confirm button.
            if (p) return
            e.preventDefault()
            ;(danger ? cancelRef : confirmRef).current?.focus()
          }}
          className="fixed top-1/2 left-1/2 z-[91] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-background p-5 shadow-2xl outline-none motion-safe:animate-pop-in"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            className="grid gap-4"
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
              <div className="grid gap-1.5">
                <D.Title className="text-base font-semibold">{o.title}</D.Title>
                {o.description && (
                  <D.Description className="text-sm text-muted-foreground">
                    {o.description}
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
                    placeholder={p.placeholder}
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
                    placeholder={p.placeholder}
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
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onDone(p ? null : false)}
                ref={cancelRef}
              >
                {o.cancelLabel ?? "Cancel"}
              </Button>
              <Button
                ref={confirmRef}
                type="submit"
                className={cn(danger && "bg-danger text-white hover:opacity-90")}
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
