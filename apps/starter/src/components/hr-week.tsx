"use client"

import {
  addDays,
  frequencies,
  frequencyLabels,
  type PayFrequency,
  payPeriod,
  today,
} from "@templates/hr/definitions"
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
  payroll?: {
    frequency: PayFrequency
    overtime: string
    multipliers: readonly string[]
    locked?: boolean
  }
}

/** Attendance stays weekly. Payroll navigation follows the selected calendar. */
export function HrWeek({ week, timeZone, payroll }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const href = payroll ? "/hr/payroll" : "/hr/time"
  const frequency = payroll?.frequency ?? "weekly"
  const { end } = payPeriod(week, frequency)
  const unit = payroll ? "pay period" : "week"
  const target = (day: string, multiplier = payroll?.locked ? undefined : payroll?.overtime) =>
    href +
    "?week=" +
    payPeriod(day, frequency).week +
    (payroll ? "&frequency=" + frequency : "") +
    (multiplier ? "&overtime=" + multiplier : "")
  const change = (day: string, multiplier?: string) =>
    start(() => router.push(target(day, multiplier), { scroll: false }))
  const link = "grid size-9 shrink-0 place-items-center rounded-md border hover:bg-accent"
  return (
    <nav
      aria-label={payroll ? "Pay period" : "Week"}
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center justify-between gap-3 max-sm:w-full">
        <Link href={target(addDays(week, -1))} className={link} aria-label={"Previous " + unit}>
          <ChevronLeft size={16} />
        </Link>
        <h2 className="text-sm font-semibold">{formatRange(week, end)}</h2>
        <Link href={target(addDays(end, 1))} className={link} aria-label={"Next " + unit}>
          <ChevronRight size={16} />
        </Link>
      </div>
      <div aria-busy={pending} className="flex flex-wrap items-center gap-2 max-sm:w-full">
        {payroll && (
          <Select
            aria-label="Pay frequency"
            name="frequency"
            value={frequency}
            disabled={pending}
            className="w-40 max-sm:w-full"
            onChange={(e) =>
              start(() =>
                router.push(href + "?frequency=" + e.target.value + "&week=" + week, {
                  scroll: false,
                }),
              )
            }
          >
            {frequencies.map((f) => (
              <option key={f} value={f}>
                {frequencyLabels[f]}
              </option>
            ))}
          </Select>
        )}
        <DatePicker
          aria-label={"Any day of the " + unit}
          name="week"
          value={week}
          disabled={pending}
          onChange={(e) => change(e.target.value)}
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
