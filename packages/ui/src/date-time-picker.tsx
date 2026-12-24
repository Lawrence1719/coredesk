"use client"

import { useCallback, useRef, useState } from "react"
import { localTimestamp } from "./calendar"
import { DatePicker, type DatePickerProps } from "./date-picker"
import { useFormReset } from "./floating"

type Props = Pick<
  DatePickerProps,
  "id" | "name" | "defaultValue" | "disabled" | "aria-invalid" | "aria-describedby"
> & { label: string }

/** A wall-clock time, not an instant: leave zone conversion to the module. */
export function DateTimePicker({ label, name, defaultValue = "", disabled, ...props }: Props) {
  const [initialDate = "", initialTime = ""] = defaultValue.split("T")
  const [day, setDay] = useState(initialDate)
  const [time, setTime] = useState(initialTime)
  const field = useRef<HTMLDivElement>(null)
  useFormReset(
    field,
    useCallback(() => {
      setDay(initialDate)
      setTime(initialTime)
    }, [initialDate, initialTime]),
  )
  return (
    <div
      ref={field}
      className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-2"
    >
      <DatePicker
        {...props}
        disabled={disabled}
        value={day}
        className="w-full"
        onChange={(e) => {
          setDay(e.target.value)
          if (!e.target.value) setTime("")
        }}
      />
      <input
        type="time"
        aria-label={label + " time"}
        value={time}
        disabled={disabled}
        aria-invalid={props["aria-invalid"]}
        aria-describedby={props["aria-describedby"]}
        onChange={(e) => setTime(e.target.value)}
        className="h-9 w-full min-w-0 rounded-md border bg-transparent px-3 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-invalid:border-danger"
      />
      {name && (
        <input type="hidden" name={name} disabled={disabled} value={localTimestamp(day, time)} />
      )}
    </div>
  )
}
