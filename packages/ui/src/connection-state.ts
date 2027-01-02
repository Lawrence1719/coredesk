const SAMPLE_LIMIT = 5
const MIN_SAMPLES = 3
const SLOW_MS = 2000
const FAST_MS = 1000
const FAILURE_LIMIT = 2
const RECOVERY_TOAST_MS = 3000
const ONLINE_MS = 45_000
const SLOW_PROBE_MS = 15_000
const RETRY_MS = 2000
const BACKOFF_MS = [2000, 4000, 8000, 16_000, 30_000]
const JITTER = 0.2

export type ConnectionState = {
  samples: number[]
  slow: boolean
  failures: number
  offlineSince: number | null
}

export const initialConnection: ConnectionState = {
  samples: [],
  slow: false,
  failures: 0,
  offlineSince: null,
}

export type ConnectionEvent =
  | { type: "probe"; ok: boolean; ms: number; at: number }
  | { type: "request"; ms: number }
  | { type: "browser-offline"; at: number }
  | { type: "browser-online" }
  | { type: "retry" }

export function connectionStatus(state: ConnectionState) {
  if (state.offlineSince !== null) return "offline"
  return state.slow ? "slow" : "online"
}

function sample(state: ConnectionState, ms: number) {
  const samples = [...state.samples, ms].slice(-SAMPLE_LIMIT)
  const sorted = [...samples].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
  const slow = state.slow ? median >= FAST_MS : samples.length >= MIN_SAMPLES && median > SLOW_MS
  return { ...state, samples, slow }
}

export function reduceConnection(state: ConnectionState, event: ConnectionEvent): ConnectionState {
  switch (event.type) {
    case "request":
      return sample(state, event.ms)
    case "browser-online":
      // Only a successful probe can confirm that the app is reachable.
      return state
    case "browser-offline":
      return { ...state, offlineSince: state.offlineSince ?? event.at, failures: 0 }
    case "retry":
      return { ...state, failures: 0 }
    case "probe": {
      if (event.ok) return sample({ ...state, failures: 0, offlineSince: null }, event.ms)
      const failures = state.failures + 1
      // Once offline, count attempts since the outage for the backoff.
      if (state.offlineSince === null && failures >= FAILURE_LIMIT) {
        return { ...state, failures: 0, offlineSince: event.at }
      }
      return { ...state, failures }
    }
  }
}

export function showRecoveryToast(state: ConnectionState, at: number) {
  return state.offlineSince !== null && at - state.offlineSince >= RECOVERY_TOAST_MS
}

export function nextProbeDelay(state: ConnectionState, visible: boolean, random: number) {
  if (!visible) return null
  let delay = state.slow ? SLOW_PROBE_MS : ONLINE_MS
  if (state.offlineSince !== null) {
    delay = BACKOFF_MS[Math.min(state.failures, BACKOFF_MS.length - 1)]!
  } else if (state.failures) delay = RETRY_MS
  return Math.round(delay * (1 + (2 * random - 1) * JITTER))
}
