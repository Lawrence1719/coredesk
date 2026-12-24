"use client"

import { createContext, type ReactNode, useContext, useMemo } from "react"
import { localDay } from "./calendar"

const ZoneFormat = createContext<Intl.DateTimeFormat | null>(null)

/** Share one formatter, not yesterday's date in a long-lived Desk layout. */
export function CalendarProvider({
  timeZone,
  children,
}: {
  timeZone: string
  children: ReactNode
}) {
  const formatter = useMemo(
    () => new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }),
    [timeZone],
  )
  return <ZoneFormat.Provider value={formatter}>{children}</ZoneFormat.Provider>
}

export function useCalendarDay() {
  const formatter = useContext(ZoneFormat)
  return formatter?.format(new Date()) ?? localDay()
}
