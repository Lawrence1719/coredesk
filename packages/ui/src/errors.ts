/**
 * Turns whatever went wrong into a sentence a person can act on. Messages
 * our own services raise are already written for people, so they pass
 * through; everything else (a crashed request, no network, a database
 * error that slipped out) becomes a short, calm explanation instead of a
 * stack trace or "TypeError: Failed to fetch".
 */

const NETWORK =
  /failed to fetch|networkerror|load failed|network request failed|err_internet|fetch failed/i

/** Postgres error codes that can reach a page, in plain words. */
const DATABASE: Record<string, string> = {
  "23505": "That already exists. Use a different name or number.",
  "23503": "This is still used somewhere else, so it can't be removed.",
  "23514": "One of the values isn't allowed. Check the form and try again.",
  "40001": "Someone changed this at the same moment. Try again.",
  "40P01": "Someone changed this at the same moment. Try again.",
  "57014": "That took too long. Try again in a moment.",
}

export const GENERIC_ERROR =
  "Something went wrong on our side. Try again, and if it keeps happening, let us know."
export const OFFLINE_ERROR = "You're offline. Check your connection and try again."

/** A message that looks like it came from code rather than from us. */
function technical(message: string) {
  return (
    /^[A-Z][a-zA-Z]*Error\b/.test(message) ||
    /\b(undefined|null) is not|cannot read propert|unexpected token|is not a function|stack|ECONN|ETIMEDOUT/i.test(
      message,
    ) ||
    /\b(relation|column|constraint|violates|syntax error|duplicate key)\b/i.test(message) ||
    message.length > 300
  )
}

export function friendlyError(e: unknown): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return OFFLINE_ERROR
  if (typeof e === "string") return technical(e) ? GENERIC_ERROR : e
  if (!e || typeof e !== "object") return GENERIC_ERROR
  const err = e as {
    message?: unknown
    code?: unknown
    cause?: { code?: unknown }
    digest?: unknown
  }
  const code =
    typeof err.code === "string"
      ? err.code
      : typeof err.cause?.code === "string"
        ? err.cause.code
        : undefined
  if (code && DATABASE[code]) return DATABASE[code]
  const message = typeof err.message === "string" ? err.message : ""
  if (NETWORK.test(message)) return OFFLINE_ERROR
  // Next.js hides server errors in production and adds a digest: say so kindly.
  if (typeof err.digest === "string" || !message) return GENERIC_ERROR
  return technical(message) ? GENERIC_ERROR : message
}
