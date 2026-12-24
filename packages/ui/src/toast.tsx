"use client"

import { CheckCircle2, Info, TriangleAlert, X, XCircle } from "lucide-react"
import { useEffect, useState, useSyncExternalStore } from "react"

import { cn } from "./cn"
import { friendlyError } from "./errors"

/**
 * Toast notifications: short messages that confirm something happened or
 * explain why it didn't, without moving the page. Call `toast` from any
 * client code; mount <Toaster /> once near the root.
 *
 *   toast.success("Invoice sent")
 *   toast.error(err)            // any error: shown in plain words
 *   toast("Copied", { description: "The link is on your clipboard." })
 */

export type ToastTone = "success" | "error" | "info" | "warning"
export type ToastInput = {
  description?: string
  /** Milliseconds. Errors stay longer by default; 0 keeps it until closed. */
  duration?: number
  action?: { label: string; onClick: () => void }
}
type Item = ToastInput & { id: number; tone: ToastTone; title: string }

let items: Item[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

function push(tone: ToastTone, title: string, opts: ToastInput = {}) {
  const id = nextId++
  // Newest on top; a pile of the same message collapses into one.
  items = [
    { id, tone, title, ...opts },
    ...items.filter(
      (t) => t.tone !== tone || t.title !== title || t.description !== opts.description,
    ),
  ].slice(0, 4)
  emit()
  return id
}

export function dismissToast(id: number) {
  items = items.filter((t) => t.id !== id)
  emit()
}

export const toast = Object.assign(
  (title: string, opts?: ToastInput) => push("info", title, opts),
  {
    success: (title: string, opts?: ToastInput) => push("success", title, opts),
    info: (title: string, opts?: ToastInput) => push("info", title, opts),
    warning: (title: string, opts?: ToastInput) => push("warning", title, opts),
    /** Accepts a message or any thrown value; technical errors become plain words. */
    error: (error: unknown, opts?: ToastInput) => push("error", friendlyError(error), opts),
  },
)

export function isNavigation(error: unknown) {
  // Next.js signals redirects and route boundaries with thrown values.
  const digest = (error as { digest?: unknown } | null)?.digest
  return (
    typeof digest === "string" && /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR)/.test(digest)
  )
}

type ActionSuccess = { ok: true; message?: string; warning?: string }
type ActionResult = ActionSuccess | { ok: false; error: string }

function succeeded(result: ActionResult): result is ActionSuccess {
  return result.ok
}

/**
 * For standalone actions, not forms with inline validation. Return the successful
 * result for follow-up work; report a failure once and let the caller roll back.
 */
export async function notifyAction<T extends ActionResult | undefined>(
  run: () => Promise<T>,
  success?: string,
): Promise<(T & ActionSuccess) | null> {
  try {
    const result = await run()
    if (!result) return null
    if (!succeeded(result)) {
      toast.error(result.error)
      return null
    }
    const message = result.message ?? success
    if (result.warning) toast.warning(result.warning)
    else if (message) toast.success(message)
    return result
  } catch (error) {
    if (isNavigation(error)) throw error
    toast.error(error)
    return null
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => items
const none: Item[] = []
const serverSnapshot = () => none

const ICONS = { success: CheckCircle2, error: XCircle, info: Info, warning: TriangleAlert }
const TONES = {
  success: "bg-success/12 text-success",
  error: "bg-danger/10 text-danger",
  info: "bg-muted text-muted-foreground",
  warning: "bg-warning/20 text-warning-foreground",
}

function ToastView({ t }: { t: Item }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = hovered || focused
  const duration = t.duration ?? (t.tone === "error" ? 7000 : 4000)
  useEffect(() => {
    if (!duration || paused) return
    const timer = setTimeout(() => dismissToast(t.id), duration)
    return () => clearTimeout(timer)
  }, [t.id, duration, paused])
  const Icon = ICONS[t.tone]
  return (
    <li
      role={t.tone === "error" ? "alert" : "status"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
      className="pointer-events-auto flex w-full shrink-0 items-start gap-3 rounded-xl border bg-background p-3 text-sm shadow-lg motion-safe:animate-pop-in"
    >
      <span
        className={cn("grid size-8 shrink-0 place-items-center rounded-full", TONES[t.tone])}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1 self-center [overflow-wrap:anywhere]">
        <p className="font-medium">{t.title}</p>
        {t.description && <p className="mt-0.5 text-muted-foreground">{t.description}</p>}
        {t.action && (
          <button
            type="button"
            onClick={() => {
              t.action?.onClick()
              dismissToast(t.id)
            }}
            className="mt-1 min-h-8 max-w-full rounded text-sm font-medium underline underline-offset-2 focus-visible:outline-2"
          >
            {t.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismissToast(t.id)}
        aria-label={`Dismiss: ${t.title}`}
        className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2"
      >
        <X className="size-4" />
      </button>
    </li>
  )
}

/**
 * Where toasts appear. Also catches errors nobody handled (a server action
 * that crashed, a dropped connection) and says so in plain words, so a
 * click never fails silently.
 */
export function Toaster({ catchUnhandled = true }: { catchUnhandled?: boolean }) {
  const list = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  useEffect(() => {
    if (!catchUnhandled) return
    const onRejection = (e: PromiseRejectionEvent) => {
      if (!isNavigation(e.reason)) toast.error(e.reason)
    }
    let connectionToast: number | undefined
    const updateConnection = () => {
      if (connectionToast !== undefined) dismissToast(connectionToast)
      connectionToast = navigator.onLine
        ? toast.success("Back online")
        : toast.warning("You're offline", {
            description: "Changes won't save until you're back online.",
            duration: 0,
          })
    }
    if (!navigator.onLine) updateConnection()
    window.addEventListener("unhandledrejection", onRejection)
    window.addEventListener("offline", updateConnection)
    window.addEventListener("online", updateConnection)
    return () => {
      window.removeEventListener("unhandledrejection", onRejection)
      window.removeEventListener("offline", updateConnection)
      window.removeEventListener("online", updateConnection)
      if (connectionToast !== undefined) dismissToast(connectionToast)
    }
  }, [catchUnhandled])
  // Keep the live region mounted: modal dialogs hide non-live siblings
  // from assistive technology, even when a toast appears above them.
  return (
    <ol
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions"
      className="pointer-events-none fixed right-0 bottom-0 left-0 z-[100] flex max-h-[100dvh] flex-col gap-2 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:left-auto sm:w-[26rem]"
    >
      {list.map((t) => (
        <ToastView key={t.id} t={t} />
      ))}
    </ol>
  )
}
