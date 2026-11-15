"use client"

import { Check, ChevronDown, Search } from "lucide-react"
import {
  Children,
  type ComponentProps,
  isValidElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"

import { cn } from "./cn"
import { Floating, useFormReset } from "./floating"

/**
 * A dropdown that looks the same everywhere and can be searched, written as
 * a drop-in for <select>: give it <option> children, and read `e.target.value`
 * in `onChange`. It posts with forms like a select (a hidden input carries
 * `name` and the value) and follows `form.reset()`.
 *
 * Keyboard: Enter, Space or the arrows open it; arrows, Home and End move;
 * typing jumps (or filters, when searchable); Enter picks; Escape closes.
 */

type Opt = { value: string; label: string; disabled: boolean }

function text(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(text).join("")
  if (isValidElement(node)) return text((node.props as { children?: ReactNode }).children)
  return ""
}

function options(children: ReactNode): Opt[] {
  const out: Opt[] = []
  const walk = (nodes: ReactNode) => {
    for (const child of Children.toArray(nodes)) {
      if (!isValidElement(child)) continue
      const el = child as ReactElement<{
        value?: string | number
        children?: ReactNode
        disabled?: boolean
      }>
      if (el.type === "option") {
        const label = text(el.props.children)
        out.push({
          value: el.props.value !== undefined ? String(el.props.value) : label,
          label,
          disabled: !!el.props.disabled,
        })
      } else walk(el.props.children)
    }
  }
  walk(children)
  return out
}

export type SelectChange = {
  target: { value: string; name: string }
  currentTarget: { value: string; name: string }
}

export type SelectProps = Omit<
  ComponentProps<"select">,
  "onChange" | "value" | "defaultValue" | "multiple"
> & {
  value?: string | number
  defaultValue?: string | number
  onChange?: (e: SelectChange) => void
  /** Show a search box. Default: when there are more than 8 options. */
  searchable?: boolean
}

export function Select({
  children,
  value,
  defaultValue,
  onChange,
  name = "",
  id,
  disabled,
  className,
  searchable,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
  title,
}: SelectProps) {
  const opts = useMemo(() => options(children), [children])
  const initial = () => String(defaultValue ?? opts.find((o) => !o.disabled)?.value ?? "")
  const [own, setOwn] = useState(initial)
  const current = value !== undefined ? String(value) : own
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const optId = (i: number) => `${listId}-o${i}`
  const canSearch = searchable ?? opts.length > 8

  useFormReset(
    triggerRef,
    useCallback(
      () => setOwn(String(defaultValue ?? opts.find((o) => !o.disabled)?.value ?? "")),
      [defaultValue, opts],
    ),
  )

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? opts.filter((o) => o.label.toLowerCase().includes(q)) : opts
  }, [opts, query])
  const selected = opts.find((o) => o.value === current)

  const show = () => {
    if (disabled) return
    setQuery("")
    const i = Math.max(
      0,
      opts.findIndex((o) => o.value === current),
    )
    setActive(i)
    setOpen(true)
    requestAnimationFrame(() => {
      const panel = panelRef.current
      ;(
        panel?.querySelector("input") ?? panel?.querySelector<HTMLElement>("[role=listbox]")
      )?.focus()
      panel?.querySelector(`#${CSS.escape(optId(i))}`)?.scrollIntoView({ block: "nearest" })
    })
  }
  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])
  const pick = (o: Opt | undefined) => {
    if (!o || o.disabled) return
    if (value === undefined) setOwn(o.value)
    if (o.value !== current)
      onChange?.({ target: { value: o.value, name }, currentTarget: { value: o.value, name } })
    close()
  }
  const move = (to: number) => {
    if (!shown.length) return
    let i = Math.min(shown.length - 1, Math.max(0, to))
    // Skip disabled options in the direction of travel.
    const dir = to >= active ? 1 : -1
    while (shown[i]?.disabled && i + dir >= 0 && i + dir < shown.length) i += dir
    setActive(i)
    panelRef.current
      ?.querySelector(`#${CSS.escape(optId(i))}`)
      ?.scrollIntoView({ block: "nearest" })
  }

  const onListKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      move(active + 1)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      move(active - 1)
    } else if (e.key === "Home") {
      e.preventDefault()
      move(0)
    } else if (e.key === "End") {
      e.preventDefault()
      move(shown.length - 1)
    } else if (e.key === "Enter" || (e.key === " " && !canSearch)) {
      e.preventDefault()
      pick(shown[active])
    } else if (e.key === "Escape") {
      e.preventDefault()
      close()
    } else if (e.key === "Tab") {
      close(false)
    } else if (!canSearch && e.key.length === 1) {
      const i = shown.findIndex(
        (o, k) => k > active && o.label.toLowerCase().startsWith(e.key.toLowerCase()),
      )
      const j =
        i >= 0 ? i : shown.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()))
      if (j >= 0) move(j)
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        // A button can't be aria-invalid; the error text is linked through aria-describedby.
        data-invalid={invalid === true || invalid === "true" ? "" : undefined}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
            e.preventDefault()
            show()
          }
        }}
        className={cn(
          "inline-flex h-9 min-w-0 items-center justify-between gap-2 rounded-md border bg-transparent px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-invalid:border-danger",
          className,
        )}
      >
        <span className={cn("truncate", !selected?.value && "text-muted-foreground")}>
          {selected?.label ?? "Choose…"}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {name && <input type="hidden" name={name} value={current} />}
      <Floating
        anchor={triggerRef}
        panelRef={panelRef}
        open={open}
        onClose={() => close(false)}
        minWidth={176}
        className="overflow-hidden p-1"
      >
        {canSearch && (
          <div className="flex items-center gap-2 border-b px-2 pb-1">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={shown[active] ? optId(active) : undefined}
              aria-label="Search options"
              value={query}
              placeholder="Search…"
              onChange={(e) => {
                setQuery(e.target.value)
                setActive(0)
              }}
              onKeyDown={onListKey}
              className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
        )}
        <div
          id={listId}
          role="listbox"
          tabIndex={canSearch ? -1 : 0}
          aria-label={ariaLabel}
          aria-activedescendant={!canSearch && shown[active] ? optId(active) : undefined}
          onKeyDown={canSearch ? undefined : onListKey}
          className="max-h-64 overflow-y-auto outline-none"
        >
          {shown.map((o, i) => (
            <div
              key={`${o.value}-${i}`}
              id={optId(i)}
              role="option"
              aria-selected={o.value === current}
              aria-disabled={o.disabled || undefined}
              onPointerMove={() => !o.disabled && setActive(i)}
              onClick={() => pick(o)}
              className={cn(
                "flex cursor-default items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-sm select-none",
                i === active && "bg-accent",
                o.disabled && "opacity-50",
                !o.value && "text-muted-foreground",
              )}
            >
              <span className="truncate">{o.label}</span>
              {o.value === current && <Check className="size-4 shrink-0" aria-hidden />}
            </div>
          ))}
          {!shown.length && (
            <p className="px-2 py-3 text-center text-sm text-muted-foreground">No matches</p>
          )}
        </div>
      </Floating>
    </>
  )
}
