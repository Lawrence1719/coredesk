"use client"

import { addDays, today, weekStart } from "@templates/hr/definitions"
import { DatePicker } from "@templates/ui/date-picker"
import { Select } from "@templates/ui/form"
import { ChevronLeft, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { formatRange } from "./hr-format"

type Props = {
  week: string
  timeZone: string
  payroll?: { overtime: string; multipliers: readonly string[]; locked?: boolean }
}

/** Attendance and payroll use the same Monday week in the HR time zone. */
export function HrWeek({ week, timeZone, payroll }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const href = payroll ? "/hr/payroll" : "/hr/time"
  const target = (day: string, multiplier = payroll?.locked ? undefined : payroll?.overtime) =>
    href + "?week=" + day + (multiplier ? "&overtime=" + multiplier : "")
  const change = (day: string, multiplier?: string) =>
    start(() => router.push(target(day, multiplier), { scroll: false }))
  const link = "grid size-9 shrink-0 place-items-center rounded-md border hover:bg-accent"
  return (
    <nav aria-label="Week" className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center justify-between gap-3 max-sm:w-full">
        <Link href={target(addDays(week, -7))} className={link} aria-label="Previous week">
          <ChevronLeft size={16} />
        </Link>
        <h2 className="text-sm font-semibold">{formatRange(week, addDays(week, 6))}</h2>
        <Link href={target(addDays(week, 7))} className={link} aria-label="Next week">
          <ChevronRight size={16} />
        </Link>
      </div>
      <div aria-busy={pending} className="flex items-center gap-2 max-sm:w-full">
        <DatePicker
          aria-label="Any day of the week"
          name="week"
          value={week}
          disabled={pending}
          onChange={(e) => change(weekStart(e.target.value))}
          today={today(timeZone)}
          clearable={false}
          className="w-40 max-sm:flex-1"
        />
        {payroll && (
          <Select
            aria-label="Hourly overtime multiplier"
            name="overtime"
            value={payroll.overtime}
            disabled={pending || payroll.locked}
            onChange={(e) => change(week, e.target.value)}
            className="w-36 max-sm:flex-1"
          >
            {payroll.multipliers.map((v) => (
              <option key={v} value={v}>
                {v}× overtime
              </option>
            ))}
          </Select>
        )}
      </div>
    </nav>
  )
}
