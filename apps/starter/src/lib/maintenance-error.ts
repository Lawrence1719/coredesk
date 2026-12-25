export const paused = {
  ok: false,
  error: "This business is temporarily paused for maintenance. Please try again later.",
} as const

/** Unwrap the database guard without leaking SQL or the team's private reason. */
export function isMaintenanceError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (("code" in error &&
      error.code === "23514" &&
      error.message.includes("Business operations paused for maintenance")) ||
      isMaintenanceError(error.cause))
  )
}
