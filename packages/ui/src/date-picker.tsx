"use client"

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react"
import {
  type KeyboardEvent,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"

import { addDays, addMonths, calendarBounds, iso, orderedRange, parse } from "./calendar"
import { useCalendarDay } from "./calendar-context"
import { cn } from "./cn"
import { Floating, useFormReset } from "./floating"
import { Select } from "./select"

/**
 * A date picker that looks the same in every browser. A drop-in for
 * <input type="date">: values are "YYYY-MM-DD" strings, `onChange` gives
 * `e.target.value`, and with a `name` it posts with forms (and follows
 * `form.reset()`).
 *
 * Keyboard: arrows move a day or a week, Page Up/Down a month, Home/End the
 * week, Enter picks, Escape closes.
 */

export type DateChange = {
  target: { value: string; name: string }
  currentTarget: { value: string; name: string }
}

export type DatePickerProps = {
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (e: DateChange) => void
  /** Earliest and latest days that can be picked ("YYYY-MM-DD"). */
  min?: string
  max?: string
  /** Override the browser day when a business supplies its own local date. */
  today?: string
  placeholder?: string
  disabled?: boolean
  /** Show a clear button (default true). */
  clearable?: boolean
  /** 0 = Sunday, 1 = Monday (default). */
  weekStartsOn?: 0 | 1
  locale?: string
  id?: string
  className?: string
  "aria-invalid"?: boolean | "true" | "false"
  "aria-describedby"?: string
  "aria-label"?: string
}

export type DateRange = { from: string; to: string }
export type DateRangePickerProps = Omit<
  DatePickerProps,
  "name" | "value" | "defaultValue" | "onChange"
> & {
  fromName?: string
  toName?: string
  value?: DateRange
  defaultValue?: DateRange
  onChange?: (range: DateRange) => void
}

const empty = { from: "", to: "" }

export function DatePicker({
  name = "",
  value,
  defaultValue,
  onChange,
  ...props
}: DatePickerProps) {
  return (
    <CalendarPicker
      {...props}
      range={false}
      fromName={name}
      value={value === undefined ? undefined : { from: value, to: "" }}
      defaultValue={{ from: defaultValue ?? "", to: "" }}
      onChange={({ from }) => {
        const target = { name, value: from }
        onChange?.({ target, currentTarget: target })
      }}
    />
  )
}

/** One visible control, two civil-date form values. A first click is only a draft. */
export function DateRangePicker(props: DateRangePickerProps) {
  return <CalendarPicker {...props} range />
}

function CalendarPicker({
  range,
  fromName = "from",
  toName = "to",
  value,
  defaultValue,
  onChange,
  min,
  max,
  today: businessDay,
  placeholder = range ? "Date range" : "Pick a date",
  disabled,
  clearable = true,
  weekStartsOn = 1,
  locale = range ? "en" : undefined,
  id,
  className,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
}: DateRangePickerProps & { range: boolean }) {
  const contextDay = useCalendarDay()
  const today = businessDay ?? contextDay
  const todayDate = parse(today) ?? new Date()
  const bounds = calendarBounds(min, max)
  const { allowed, clamp } = bounds
  const { from: initialFrom, to: initialTo } = defaultValue ?? empty
  const [own, setOwn] = useState(defaultValue ?? empty)
  const current = value ?? own
  const [anchor, setAnchor] = useState("")
  const [hover, setHover] = useState("")
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState<Date>(() => parse(current.from || current.to) ?? todayDate)
  const focus = clamp(cursor)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const gridId = useId()

  useFormReset(
    triggerRef,
    useCallback(() => {
      setOwn({ from: initialFrom, to: initialTo })
      setAnchor("")
      setHover("")
      setOpen(false)
    }, [initialFrom, initialTo]),
  )

  const fmtDay = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }),
    [locale],
  )
  const fmtLong = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    [locale],
  )
  const fmtMonth = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }),
    [locale],
  )
  const weekdays = useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" })
    // 2024-01-07 is a Sunday.
    return Array.from({ length: 7 }, (_, i) =>
      f.format(new Date(Date.UTC(2024, 0, 7 + ((i + weekStartsOn) % 7)))),
    )
  }, [locale, weekStartsOn])

  const from = parse(current.from)
  const to = parse(current.to)
  const selected = from ?? to
  const display = (fmt: Intl.DateTimeFormat) => {
    // ICU versions disagree on thin vs regular spaces around the range separator.
    if (from && to) return fmt.formatRange(from, to).replace(/\s+/g, " ")
    if (from) return (range ? "From " : "") + fmt.format(from)
    return to ? "To " + fmt.format(to) : placeholder
  }
  const year = focus.getUTCFullYear()
  const month = focus.getUTCMonth()
  // A rolling list keeps birthday jumps quick without rendering thousands
  // of options. Navigation is limited only by the field's min and max.
  const startYear = Math.max(bounds.first.getUTCFullYear(), year - 110)
  const endYear = Math.min(bounds.last.getUTCFullYear(), year + 20)
  const monthNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" })
    return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(Date.UTC(2024, i, 1))))
  }, [locale])
  const monthAvailable = (i: number) =>
    (year > bounds.first.getUTCFullYear() || i >= bounds.first.getUTCMonth()) &&
    (year < bounds.last.getUTCFullYear() || i <= bounds.last.getUTCMonth())

  // Month jumps can replace the focused DOM node. Restore it during the
  // commit so the next keystroke cannot fall through to the page.
  const focusKey = iso(focus)
  useLayoutEffect(() => {
    if (!open) return
    const focusButton = () =>
      panelRef.current?.querySelector<HTMLButtonElement>("[data-focus=true]")?.focus()
    if (panelRef.current) {
      focusButton()
      return
    }
    // The floating portal mounts after its container is resolved.
    const frame = requestAnimationFrame(focusButton)
    return () => cancelAnimationFrame(frame)
  }, [open, focusKey])
  const show = () => {
    if (disabled || bounds.first > bounds.last) return
    setCursor(clamp(selected ?? todayDate))
    setOpen(true)
  }
  const close = useCallback((refocus = true) => {
    setAnchor("")
    setHover("")
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])
  const commit = (next: DateRange) => {
    if (value === undefined) setOwn(next)
    if (next.from !== current.from || next.to !== current.to) onChange?.(next)
    close()
  }
  const go = (d: Date) => {
    setHover("")
    setCursor(clamp(d))
  }
  const pick = (d: Date) => {
    if (!allowed(d)) return
    const day = iso(d)
    if (!range) commit({ from: day, to: "" })
    else if (anchor) commit(orderedRange(anchor, day))
    else {
      setAnchor(day)
      go(d)
    }
  }
  const startDate = parse(anchor)
  const preview = anchor ? orderedRange(anchor, hover || focusKey) : current

  // The visible month, as weeks.
  const first = addDays(focus, 1 - focus.getUTCDate())
  const lead = (first.getUTCDay() - weekStartsOn + 7) % 7
  const start = addDays(first, -lead)
  const weeks = Array.from({ length: open ? 6 : 0 }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)),
  )

  const onGridKey = (e: KeyboardEvent) => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focus, e.shiftKey ? 12 : 1),
      Home: () => addDays(focus, -((focus.getUTCDay() - weekStartsOn + 7) % 7)),
      End: () => addDays(focus, 6 - ((focus.getUTCDay() - weekStartsOn + 7) % 7)),
    }
    const m = moves[e.key]
    if (m) {
      e.preventDefault()
      go(m())
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      pick(focus)
    }
  }

  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled || bounds.first > bounds.last}
        data-picker=""
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? gridId + "-dialog" : undefined}
        // A button can't be aria-invalid; the error text is linked through aria-describedby.
        data-invalid={invalid === true || invalid === "true" ? "" : undefined}
        aria-describedby={describedBy}
        aria-label={
          ariaLabel ? `${ariaLabel}${selected ? `: ${display(fmtLong)}` : ""}` : undefined
        }
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) close()
          else if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            show()
          }
        }}
        className={cn(
          "inline-flex h-9 w-full min-w-0 items-center gap-2 rounded-md border bg-transparent px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-invalid:border-danger",
          clearable && selected && "pr-8",
        )}
      >
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className={cn("truncate", !selected && "text-muted-foreground")}>
          {display(fmtDay)}
        </span>
      </button>
      {clearable && selected && !disabled && (
        <button
          type="button"
          onClick={() => commit(empty)}
          aria-label={range ? "Clear date range" : "Clear the date"}
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
      {fromName && <input type="hidden" name={fromName} value={current.from} disabled={disabled} />}
      {range && toName && (
        <input type="hidden" name={toName} value={current.to} disabled={disabled} />
      )}
      <Floating
        anchor={triggerRef}
        panelRef={panelRef}
        open={open}
        onClose={() => close(false)}
        matchWidth={false}
        role="dialog"
        id={gridId + "-dialog"}
        label={range ? "Choose a date range" : "Choose a date"}
        className="w-76 p-3"
      >
        {open && (
          <div className="mb-3 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => go(addMonths(focus, -1))}
              disabled={first <= bounds.first}
              aria-label="Previous month"
              className="rounded-md p-2 hover:bg-accent disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </button>
            <Select
              value={month}
              aria-label="Month"
              searchable={false}
              className="h-8 flex-1 gap-1 px-2 font-medium"
              onChange={(e) => go(addMonths(focus, Number(e.target.value) - month))}
            >
              {monthNames.map((name, i) => (
                <option key={name} value={i} disabled={!monthAvailable(i)}>
                  {name}
                </option>
              ))}
            </Select>
            <Select
              value={year}
              aria-label="Year"
              className="h-8 flex-1 gap-1 px-2 font-medium tabular-nums"
              onChange={(e) => go(addMonths(focus, (Number(e.target.value) - year) * 12))}
            >
              {Array.from({ length: endYear - startYear + 1 }, (_, i) => (
                <option key={startYear + i}>{startYear + i}</option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => go(addMonths(focus, 1))}
              disabled={addMonths(first, 1) > bounds.last}
              aria-label="Next month"
              className="rounded-md p-2 hover:bg-accent disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </button>
            <span aria-live="polite" className="sr-only">
              {fmtMonth.format(first)}
            </span>
          </div>
        )}
        {range && (
          <div role="status" className="mb-2 text-center text-sm text-muted-foreground">
            {startDate ? (
              <>
                <span className="font-medium text-foreground">{fmtDay.format(startDate)}</span> →
                Choose end date
              </>
            ) : (
              "Choose start date"
            )}
          </div>
        )}
        <table
          id={gridId}
          aria-multiselectable={range || undefined}
          onPointerLeave={() => setHover("")}
          role="grid"
          aria-label={fmtMonth.format(first)}
          className="w-full border-collapse text-center text-sm"
          onKeyDown={onGridKey}
        >
          <thead>
            <tr>
              {weekdays.map((d) => (
                <th key={d} scope="col" className="pb-1 text-xs font-normal text-muted-foreground">
                  {d.slice(0, 2)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={iso(week[0] as Date)}>
                {week.map((d) => {
                  const key = iso(d)
                  const inMonth = d.getUTCMonth() === first.getUTCMonth()
                  const endpoint = key === preview.from || key === preview.to
                  const inside = !!preview.from && key > preview.from && key < preview.to
                  const isSel = anchor ? key === anchor : endpoint || inside
                  const isFocus = key === focusKey
                  const ok = allowed(d)
                  return (
                    <td
                      key={key}
                      role="gridcell"
                      aria-selected={isSel}
                      className={range ? "py-0.5" : "p-0.5"}
                    >
                      <button
                        type="button"
                        tabIndex={isFocus ? 0 : -1}
                        data-focus={isFocus}
                        disabled={!ok}
                        aria-current={key === today ? "date" : undefined}
                        aria-label={fmtLong.format(d)}
                        onPointerEnter={anchor && ok ? () => setHover(key) : undefined}
                        onClick={() => pick(d)}
                        className={cn(
                          "grid h-8 w-full pointer-coarse:h-9 place-items-center rounded-md tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30",
                          !inMonth && "text-muted-foreground/60",
                          key === today && !isSel && "font-semibold underline underline-offset-4",
                          inside && "rounded-none bg-primary/10 text-foreground",
                          endpoint && "bg-primary text-primary-foreground hover:bg-primary",
                          endpoint &&
                            preview.from &&
                            preview.to &&
                            preview.from !== preview.to &&
                            (key === preview.from ? "rounded-r-none" : "rounded-l-none"),
                        )}
                      >
                        {d.getUTCDate()}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 flex justify-between border-t pt-2 text-sm">
          <button
            type="button"
            disabled={!allowed(todayDate)}
            onClick={() => pick(todayDate)}
            className="rounded px-2 py-1 font-medium hover:bg-accent disabled:opacity-40"
          >
            Today
          </button>
          {anchor && (
            <>
              <button
                type="button"
                className="rounded px-2 py-1 hover:bg-accent"
                onClick={() => commit({ from: anchor, to: "" })}
              >
                From only
              </button>
              <button
                type="button"
                className="rounded px-2 py-1 hover:bg-accent"
                onClick={() => commit({ from: "", to: anchor })}
              >
                To only
              </button>
            </>
          )}
          {clearable && (
            <button
              type="button"
              onClick={() => commit(empty)}
              className="rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>
      </Floating>
    </span>
  )
}
