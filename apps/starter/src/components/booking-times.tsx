"use client"

import { EmptyState, ErrorState, LoadingState } from "@templates/ui/states"
import { CalendarDays } from "lucide-react"
import { useEffect, useState } from "react"

// A new day, service or person invalidates the old selection immediately.
// Requests for past choices may still resolve, especially server actions.
export function useBookingTimes(load: ((signal: AbortSignal) => Promise<string[]>) | null) {
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<{
    load: typeof load
    attempt: number
    slots: string[] | null
    selected: string
  }>()
  const current = response?.load === load && response?.attempt === attempt ? response : undefined
  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    function finish(slots: string[] | null) {
      if (!controller.signal.aborted) setResponse({ load, attempt, slots, selected: "" })
    }
    load(controller.signal).then(finish, () => finish(null))
    return () => controller.abort()
  }, [load, attempt])

  const slots = current?.slots
  let feedback = null
  if (load && !current) feedback = <LoadingState layout="slots" label="Finding available times…" />
  else if (slots === null)
    feedback = (
      <ErrorState
        compact
        className="px-0"
        title="Couldn’t load available times"
        onRetry={() => setAttempt((n) => n + 1)}
      />
    )
  else if (slots?.length === 0)
    feedback = (
      <EmptyState
        compact
        className="px-0"
        icon={<CalendarDays />}
        title="No times available that day"
        description="Choose another day to check availability."
      />
    )
  return {
    slots,
    feedback,
    startsAt: current?.selected ?? "",
    setStartsAt: (selected: string) => {
      if (current) setResponse({ ...current, selected })
    },
    removeSelected: () => {
      if (current && slots)
        setResponse({
          ...current,
          selected: "",
          slots: slots.filter((slot) => slot !== current.selected),
        })
    },
  }
}
