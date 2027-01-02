import { expect, it } from "vitest"
import {
  type ConnectionState,
  connectionStatus,
  initialConnection,
  nextProbeDelay,
  reduceConnection,
  showRecoveryToast,
} from "../../packages/ui/src/connection-state"

const fail = (state: ConnectionState) =>
  reduceConnection(state, { type: "probe", ok: false, ms: 5000, at: 100 })
const success = (state: ConnectionState, ms = 100) =>
  reduceConnection(state, { type: "probe", ok: true, ms, at: 5000 })
const requests = (state: ConnectionState, ...times: number[]) =>
  times.reduce((s, ms) => reduceConnection(s, { type: "request", ms }), state)
const delay = (state: ConnectionState) => nextProbeDelay(state, true, 0.5)

it("requires three samples and a median strictly over two seconds", () => {
  const first = success(initialConnection, 3000)
  expect(connectionStatus(first)).toBe("online")
  expect(connectionStatus(requests(first, 3000))).toBe("online")
  expect(connectionStatus(requests(first, 2000, 100))).toBe("online")
  expect(connectionStatus(requests(first, 3000, 100))).toBe("slow")
  expect(connectionStatus(requests(initialConnection, 100, 100, 3000, 3000))).toBe("online")
})

it("uses the last five timings and stays slow until the median is under one second", () => {
  const slow = requests(initialConnection, 3000, 3000, 3000)
  expect(delay(slow)).toBe(15_000)
  const borderline = requests(slow, 1000, 1000, 1000)
  expect(connectionStatus(borderline)).toBe("slow")
  expect(connectionStatus(requests(borderline, 900, 900, 900))).toBe("online")
})

it("requires consecutive failed probes and retries the first quickly", () => {
  const first = fail(initialConnection)
  expect(connectionStatus(first)).toBe("online")
  expect(delay(first)).toBe(2000)
  expect(connectionStatus(fail(success(first)))).toBe("online")
  const slow = requests(first, 3000, 3000, 3000)
  expect(connectionStatus(slow)).toBe("slow")
  expect(connectionStatus(fail(slow))).toBe("offline")
  expect(connectionStatus(fail(first))).toBe("offline")
  expect(connectionStatus(requests(fail(first), 10, 10, 10))).toBe("offline")
})

it("goes offline immediately but waits for a successful probe to recover", () => {
  const offline = reduceConnection(initialConnection, { type: "browser-offline", at: 0 })
  expect(connectionStatus(offline)).toBe("offline")
  const checking = reduceConnection(offline, { type: "browser-online" })
  expect(connectionStatus(checking)).toBe("offline")
  expect(connectionStatus(success(checking))).toBe("online")
  expect(showRecoveryToast(checking, 2999)).toBe(false)
  expect(showRecoveryToast(checking, 3000)).toBe(true)
  expect(showRecoveryToast(success(checking), 10_000)).toBe(false)
})

it("backs off to thirty seconds and resets on Retry now without ending the outage", () => {
  let state = fail(fail(initialConnection))
  for (const seconds of [2, 4, 8, 16, 30, 30]) {
    expect(delay(state)).toBe(seconds * 1000)
    state = fail(state)
  }
  const retry = reduceConnection(state, { type: "retry" })
  expect(connectionStatus(retry)).toBe("offline")
  expect(delay(retry)).toBe(2000)
  expect(delay(success(retry))).toBe(45_000)
})

it("skips hidden tabs and jitters each interval by at most twenty percent", () => {
  for (const state of [
    initialConnection,
    requests(initialConnection, 3000, 3000, 3000),
    fail(initialConnection),
    fail(fail(initialConnection)),
  ]) {
    expect(nextProbeDelay(state, false, 0)).toBeNull()
    expect(nextProbeDelay(state, true, 0)).toBe(delay(state)! * 0.8)
    expect(nextProbeDelay(state, true, 1)).toBe(delay(state)! * 1.2)
  }
})
