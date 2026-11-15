"use client"

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react"
import { type KeyboardEvent, useCallback, useId, useMemo, useRef, useState } from "react"

import { cn } from "./cn"
import { Floating, useFormReset } from "./floating"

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

const pad = (n: number) => String(n).padStart(2, "0")
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const parse = (s: string | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
const addMonths = (d: Date, n: number) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()
  x.setUTCDate(Math.min(d.getUTCDate(), last))
  return x
}
const todayIso = () => {
  const n = new Date()
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`
}

export function DatePicker({
  name = "",
  value,
  defaultValue,
  onChange,
  min,
  max,
  placeholder = "Pick a date",
  disabled,
  clearable = true,
  weekStartsOn = 1,
  locale,
  id,
  className,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
}: DatePickerProps) {
  const [own, setOwn] = useState(defaultValue ?? "")
  const current = value !== undefined ? value : own
  const [open, setOpen] = useState(false)
  const [focus, setFocus] = useState<Date>(() => parse(current) ?? parse(todayIso()) ?? new Date())
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const gridId = useId()

  useFormReset(
    triggerRef,
    useCallback(() => setOwn(defaultValue ?? ""), [defaultValue]),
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

  const selected = parse(current)
  const allowed = (d: Date) => (!min || iso(d) >= min) && (!max || iso(d) <= max)

  const set = (v: string) => {
    if (value === undefined) setOwn(v)
    if (v !== current) onChange?.({ target: { value: v, name }, currentTarget: { value: v, name } })
  }
  const show = () => {
    if (disabled) return
    setFocus(selected ?? parse(todayIso()) ?? new Date())
    setOpen(true)
    requestAnimationFrame(() =>
      panelRef.current?.querySelector<HTMLElement>("[data-focus=true]")?.focus(),
    )
  }
  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])
  const pick = (d: Date) => {
    if (!allowed(d)) return
    set(iso(d))
    close()
  }
  const go = (d: Date) => {
    setFocus(d)
    requestAnimationFrame(() =>
      panelRef.current?.querySelector<HTMLElement>("[data-focus=true]")?.focus(),
    )
  }

  // The visible month, as weeks.
  const first = new Date(Date.UTC(focus.getUTCFullYear(), focus.getUTCMonth(), 1))
  const lead = (first.getUTCDay() - weekStartsOn + 7) % 7
  const start = addDays(first, -lead)
  const weeks = Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)),
  )
  const today = todayIso()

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
    } else if (e.key === "Escape") {
      e.preventDefault()
      close()
    }
  }

  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        // A button can't be aria-invalid; the error text is linked through aria-describedby.
        data-invalid={invalid === true || invalid === "true" ? "" : undefined}
        aria-describedby={describedBy}
        aria-label={
          ariaLabel ? `${ariaLabel}${selected ? `: ${fmtLong.format(selected)}` : ""}` : undefined
        }
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            show()
          }
        }}
        className={cn(
          "inline-flex h-9 w-full min-w-0 items-center gap-2 rounded-md border bg-transparent px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-invalid:border-danger",
          clearable && current && "pr-8",
        )}
      >
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className={cn("truncate", !selected && "text-muted-foreground")}>
          {selected ? fmtDay.format(selected) : placeholder}
        </span>
      </button>
      {clearable && current && !disabled && (
        <button
          type="button"
          onClick={() => set("")}
          aria-label="Clear the date"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
      {name && <input type="hidden" name={name} value={current} />}
      <Floating
        anchor={triggerRef}
        panelRef={panelRef}
        open={open}
        onClose={() => close(false)}
        matchWidth={false}
        role="dialog"
        label="Choose a date"
        className="w-72 p-3"
      >
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => go(addMonths(focus, -1))}
            aria-label="Previous month"
            className="rounded p-1.5 hover:bg-accent"
          >
            <ChevronLeft className="size-4" />
          </button>
          <p className="text-sm font-medium" aria-live="polite">
            {fmtMonth.format(first)}
          </p>
          <button
            type="button"
            onClick={() => go(addMonths(focus, 1))}
            aria-label="Next month"
            className="rounded p-1.5 hover:bg-accent"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <table
          id={gridId}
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
                  const isSel = key === current
                  const isFocus = key === iso(focus)
                  const ok = allowed(d)
                  return (
                    <td key={key} role="gridcell" aria-selected={isSel} className="p-0.5">
                      <button
                        type="button"
                        tabIndex={isFocus ? 0 : -1}
                        data-focus={isFocus}
                        disabled={!ok}
                        aria-current={key === today ? "date" : undefined}
                        aria-label={fmtLong.format(d)}
                        onClick={() => pick(d)}
                        className={cn(
                          "grid size-8 w-full place-items-center rounded-md tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30",
                          !inMonth && "text-muted-foreground/60",
                          key === today && !isSel && "font-semibold underline underline-offset-4",
                          isSel && "bg-primary text-primary-foreground hover:bg-primary",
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
            disabled={!allowed(parse(today) as Date)}
            onClick={() => pick(parse(today) as Date)}
            className="rounded px-2 py-1 font-medium hover:bg-accent disabled:opacity-40"
          >
            Today
          </button>
          {clearable && (
            <button
              type="button"
              onClick={() => {
                set("")
                close()
              }}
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
