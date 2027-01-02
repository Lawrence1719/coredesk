import { connectionStore } from "@coredesk/ui/connection-status"
import { toast } from "@coredesk/ui/toast"
import { afterEach, expect, it, vi } from "vitest"

const unsubscribers: (() => void)[] = []
const read = connectionStore.getSnapshot
function mount() {
  unsubscribers.push(connectionStore.subscribe(() => {}))
}

afterEach(() => {
  for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  vi.spyOn(Math, "random").mockReturnValue(0.5)
  const tab = Object.assign(new EventTarget(), { hidden: false })
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 503 }))
  vi.stubGlobal("document", tab)
  vi.stubGlobal("window", new EventTarget())
  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("location", new URL("https://desk.test"))
  vi.stubGlobal("fetch", fetch)
  vi.stubGlobal("PerformanceObserver", undefined)
  return { tab, fetch }
}

it("shares one loop, pauses when hidden and stops on the last unsubscribe", async () => {
  const { tab, fetch } = setup()
  mount()
  mount()
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "/api/ping",
    expect.objectContaining({ cache: "no-store" }),
  )
  await vi.advanceTimersByTimeAsync(45_000)
  expect(fetch).toHaveBeenCalledTimes(2)
  unsubscribers.pop()!()
  tab.hidden = true
  tab.dispatchEvent(new Event("visibilitychange"))
  await vi.advanceTimersByTimeAsync(90_000)
  expect(fetch).toHaveBeenCalledTimes(2)
  tab.hidden = false
  tab.dispatchEvent(new Event("visibilitychange"))
  expect(fetch).toHaveBeenCalledTimes(3)
  unsubscribers.pop()!()
  await vi.advanceTimersByTimeAsync(90_000)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it("aborts two timed out probes, retries immediately and accepts any HTTP response", async () => {
  const { fetch } = setup()
  const timeout = (_url: string, { signal }: RequestInit) =>
    new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)))
  fetch.mockImplementationOnce(timeout).mockImplementationOnce(timeout)
  mount()
  await vi.advanceTimersByTimeAsync(5000)
  expect(read().status).toBe("online")
  await vi.advanceTimersByTimeAsync(7000)
  expect(read().status).toBe("offline")
  read().retryNow()
  expect(fetch).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(0)
  expect(read().status).toBe("online")
})

it("waits for confirmation and only announces recovery after a sustained outage", async () => {
  const { fetch } = setup()
  const success = vi.spyOn(toast, "success")
  mount()
  window.dispatchEvent(new Event("offline"))
  window.dispatchEvent(new Event("online"))
  expect(read().status).toBe("offline")
  await vi.advanceTimersByTimeAsync(0)
  expect(read().status).toBe("online")
  expect(success).not.toHaveBeenCalled()
  window.dispatchEvent(new Event("offline"))
  fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"))
  await vi.advanceTimersByTimeAsync(3000)
  window.dispatchEvent(new Event("online"))
  await vi.advanceTimersByTimeAsync(0)
  expect(success).toHaveBeenCalledExactlyOnceWith("Back online")
})

async function observeRequests() {
  setup()
  let observe: (list: { getEntries: () => object[] }) => void
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      constructor(callback: typeof observe) {
        observe = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  mount()
  await vi.advanceTimersByTimeAsync(0)
  return (name: string, responseStart = 12_500) =>
    observe({ getEntries: () => [{ name, startTime: 10_000, responseStart, duration: 8000 }] })
}

it("only samples valid same-origin responses and counts the heartbeat once", async () => {
  const record = await observeRequests()
  record("https://desk.test/api/ping?x=1")
  record("https://other.test/action")
  record("https://desk.test/no-response", 0)
  record("https://desk.test/backwards", 9999)
  record("https://desk.test/invalid", Number.POSITIVE_INFINITY)
  record("https://desk.test/action")
  expect(read().status).toBe("online")
  record("https://desk.test/action")
  expect(read().status).toBe("slow")
})

it("stays online for long streams with fast first bytes and turns slow for late first bytes", async () => {
  const record = await observeRequests()
  const page = "https://desk.test/dashboard?_rsc=1"
  record(page, 10_050)
  record(page, 10_050)
  expect(read().status).toBe("online")
  record(page, 12_500)
  record(page, 12_500)
  expect(read().status).toBe("online")
  record(page, 12_500)
  expect(read().status).toBe("slow")
})

it("starts the backoff over after an unsuccessful manual retry", async () => {
  const { fetch } = setup()
  fetch.mockRejectedValue(new TypeError("Failed to fetch"))
  mount()
  window.dispatchEvent(new Event("offline"))
  await vi.advanceTimersByTimeAsync(6000)
  expect(read().retryAt).toBe(Date.now() + 8000)
  read().retryNow()
  await vi.advanceTimersByTimeAsync(0)
  expect(read().retryAt).toBe(Date.now() + 2000)
})
