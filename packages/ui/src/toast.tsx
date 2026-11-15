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
  items = [{ id, tone, title, ...opts }, ...items.filter((t) => t.title !== title)].slice(0, 4)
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

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => items
const none: Item[] = []
const serverSnapshot = () => none

const ICONS = { success: CheckCircle2, error: XCircle, info: Info, warning: TriangleAlert }
const TONES = {
  success: "text-success",
  error: "text-danger",
  info: "text-muted-foreground",
  warning: "text-warning-foreground",
}

function ToastView({ t }: { t: Item }) {
  const [paused, setPaused] = useState(false)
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
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-background p-3.5 text-sm shadow-lg motion-safe:animate-pop-in"
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", TONES[t.tone])} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t.title}</p>
        {t.description && <p className="mt-0.5 text-muted-foreground">{t.description}</p>}
        {t.action && (
          <button
            type="button"
            onClick={() => {
              t.action?.onClick()
              dismissToast(t.id)
            }}
            className="mt-2 text-sm font-medium underline underline-offset-2"
          >
            {t.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismissToast(t.id)}
        aria-label="Dismiss"
        className="-m-1 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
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
      // Next.js uses thrown values for redirects and not-found: those aren't errors.
      const digest = (e.reason as { digest?: string } | null)?.digest
      if (
        typeof digest === "string" &&
        /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR)/.test(digest)
      )
        return
      toast.error(e.reason)
    }
    const onOffline = () =>
      toast.warning("You're offline", {
        description: "Changes won't save until you're back online.",
      })
    const onOnline = () => toast.success("Back online")
    window.addEventListener("unhandledrejection", onRejection)
    window.addEventListener("offline", onOffline)
    window.addEventListener("online", onOnline)
    return () => {
      window.removeEventListener("unhandledrejection", onRejection)
      window.removeEventListener("offline", onOffline)
      window.removeEventListener("online", onOnline)
    }
  }, [catchUnhandled])
  return (
    <ol
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 bottom-4 left-4 z-[100] flex flex-col gap-2 sm:left-auto sm:w-96"
    >
      {list.map((t) => (
        <ToastView key={t.id} t={t} />
      ))}
    </ol>
  )
}
