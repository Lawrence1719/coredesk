"use client"

import { WifiOff } from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "./button"
import {
  connectionStatus,
  initialConnection,
  nextProbeDelay,
  reduceConnection,
  showRecoveryToast,
} from "./connection-state"
import { toast } from "./toast"

const PING = "/api/ping"
const TIMEOUT_MS = 5000

type Connection = {
  status: ReturnType<typeof connectionStatus>
  retryAt: number | null
  retryNow: () => void
}

const listeners = new Set<() => void>()
let monitor: ReturnType<typeof startMonitor> | undefined
const initial: Connection = {
  status: "online",
  retryAt: null,
  retryNow: () => monitor?.retryNow(),
}
let current = initial

function startMonitor() {
  let state = initialConnection
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: AbortController | undefined

  function publish(next: number | null) {
    const status = connectionStatus(state)
    const retryAt = status === "offline" ? next : null
    if (status === current.status && retryAt === current.retryAt) return
    current = { ...initial, status, retryAt }
    for (const listener of listeners) listener()
  }

  function schedule() {
    clearTimeout(timer)
    const delay = nextProbeDelay(state, !document.hidden, Math.random())
    if (delay === null) return publish(null)
    timer = setTimeout(probe, delay)
    publish(Date.now() + delay)
  }

  function cancel() {
    clearTimeout(timer)
    active?.abort()
    active = undefined
  }

  async function probe(manual = false) {
    cancel()
    publish(null)
    if (document.hidden) return
    const controller = new AbortController()
    active = controller
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
    const start = performance.now()
    let ok = false
    try {
      // Even an HTTP error means we reached the server.
      await fetch(PING, { cache: "no-store", signal: controller.signal })
      ok = true
    } catch {
      // Timeouts and network errors count alike.
    } finally {
      clearTimeout(timeout)
    }
    // Hiding the tab or starting another probe invalidates this result.
    if (active !== controller) return
    active = undefined
    const at = Date.now()
    if (ok && showRecoveryToast(state, at)) toast.success("Back online")
    state = reduceConnection(state, { type: "probe", ok, at, ms: performance.now() - start })
    if (manual && !ok) state = reduceConnection(state, { type: "retry" })
    schedule()
  }

  function offline() {
    cancel()
    state = reduceConnection(state, { type: "browser-offline", at: Date.now() })
    schedule()
  }

  function online() {
    state = reduceConnection(state, { type: "browser-online" })
    probe()
  }

  function visibility() {
    if (!document.hidden) return probe()
    cancel()
    publish(null)
  }

  let observer: PerformanceObserver | undefined
  if (typeof PerformanceObserver !== "undefined") {
    observer = new PerformanceObserver((list) => {
      const before = connectionStatus(state)
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        const url = new URL(entry.name)
        if (url.origin !== location.origin || url.pathname === PING || !entry.responseStart)
          continue
        // Stop at the first byte so rendering the rest of a streamed page doesn't count as slowness.
        const ms = entry.responseStart - entry.startTime
        if (!Number.isFinite(ms) || ms < 0) continue
        state = reduceConnection(state, { type: "request", ms })
      }
      // Ordinary requests mustn't keep pushing the heartbeat into the future.
      if (!active && !state.failures && connectionStatus(state) !== before) schedule()
      else publish(current.retryAt)
    })
    observer.observe({ entryTypes: ["resource"] })
  }
  window.addEventListener("offline", offline)
  window.addEventListener("online", online)
  document.addEventListener("visibilitychange", visibility)
  if (navigator.onLine === false) offline()
  else probe()

  return {
    retryNow() {
      probe(true)
    },
    stop() {
      cancel()
      observer?.disconnect()
      window.removeEventListener("offline", offline)
      window.removeEventListener("online", online)
      document.removeEventListener("visibilitychange", visibility)
    },
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) monitor = startMonitor()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      monitor?.stop()
      monitor = undefined
      current = initial
    }
  }
}

export const connectionStore = {
  subscribe,
  getSnapshot: () => current,
  getServerSnapshot: () => initial,
}

export function useConnection() {
  return useSyncExternalStore(
    subscribe,
    connectionStore.getSnapshot,
    connectionStore.getServerSnapshot,
  )
}

function Countdown({ retryAt }: { retryAt: number | null }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (retryAt === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [retryAt])
  const seconds = retryAt === null ? 0 : Math.ceil((retryAt - now) / 1000)
  return (
    <span aria-live="off" className="block tabular-nums">
      {seconds > 0 ? `Reconnecting in ${seconds} s…` : "Reconnecting…"}
    </span>
  )
}

export function ConnectionBanner() {
  const { status, retryAt, retryNow } = useConnection()
  const banner = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = banner.current
    if (!element || status !== "offline") return
    // Keep sticky navigation reachable when the message wraps on a phone.
    const style = document.documentElement.style
    const resize = new ResizeObserver(() => {
      style.setProperty("--connection-height", `${element.offsetHeight}px`)
    })
    resize.observe(element)
    return () => {
      resize.disconnect()
      style.removeProperty("--connection-height")
    }
  }, [status])

  return (
    <div role="status" aria-live="assertive" aria-atomic="false">
      {status === "offline" && (
        <div
          ref={banner}
          className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 border-b bg-background px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 text-sm print:hidden"
        >
          <WifiOff aria-hidden className="hidden size-5 shrink-0 text-danger sm:block" />
          <div>
            <strong>You're offline.</strong> Changes won't save until you reconnect.
            <Countdown retryAt={retryAt} />
          </div>
          <Button type="button" onClick={retryNow}>
            Retry now
          </Button>
        </div>
      )}
    </div>
  )
}

export function ConnectionPill() {
  const { status } = useConnection()
  return (
    <span aria-live="polite" className="empty:hidden">
      {status === "slow" && (
        <span
          data-connection-slow
          title="Saving may take longer than usual."
          className="inline-block whitespace-nowrap rounded-full bg-warning/20 px-2 py-1 text-xs font-medium text-warning-foreground max-sm:absolute max-sm:right-4 max-sm:bottom-1"
        >
          Slow connection
        </span>
      )}
    </span>
  )
}
