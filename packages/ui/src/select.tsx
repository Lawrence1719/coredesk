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
import { dropdownRow } from "./dropdown-styles"
import { Floating, useFormReset } from "./floating"
import { enabledIndex, filterOptions, type Option as Opt } from "./select-options"

/**
 * A dropdown that looks the same everywhere and can be searched, written as
 * a drop-in for <select>: give it <option> children, and read `e.target.value`
 * in `onChange`. It posts with forms like a select (a hidden input carries
 * `name` and the value) and follows `form.reset()`.
 *
 * Keyboard: Enter, Space or the arrows open it; arrows, Home and End move;
 * typing jumps (or filters, when searchable); Enter picks; Escape closes.
 */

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
  /** A free-text field with suggestions. Typing a new value is allowed. */
  editable?: boolean
  maxLength?: number
  placeholder?: string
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
  editable = false,
  maxLength,
  placeholder,
  required,
  form,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
  title,
}: SelectProps) {
  const opts = useMemo(() => options(children), [children])
  const initial = String(
    defaultValue ?? (editable ? "" : (opts.find((o) => !o.disabled)?.value ?? "")),
  )
  const [own, setOwn] = useState(initial)
  const current = value !== undefined ? String(value) : own
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const triggerRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const optId = (i: number) => `${listId}-o${i}`
  const canSearch = !editable && (searchable ?? opts.length > 8)

  useFormReset(
    triggerRef,
    useCallback(() => {
      setOwn(initial)
      setOpen(false)
    }, [initial]),
  )

  const shown = useMemo(() => filterOptions(opts, query), [opts, query])
  const selected = opts.find((o) => o.value === current)

  const show = () => {
    if (disabled) return
    setQuery("")
    const selectedIndex = opts.findIndex((o) => !o.disabled && o.value === current)
    const i = editable
      ? -1
      : selectedIndex >= 0
        ? selectedIndex
        : opts.findIndex((o) => !o.disabled)
    setActive(i)
    setOpen(true)
    if (!editable)
      requestAnimationFrame(() => {
        const panel = panelRef.current
        ;(
          panel?.querySelector("input") ?? panel?.querySelector<HTMLElement>("[role=listbox]")
        )?.focus({ preventScroll: true })
        panel?.querySelector(`#${CSS.escape(optId(i))}`)?.scrollIntoView({ block: "nearest" })
      })
  }
  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])
  const change = (next: string) => {
    if (value === undefined) setOwn(next)
    if (next !== current)
      onChange?.({ target: { value: next, name }, currentTarget: { value: next, name } })
  }
  const pick = (o: Opt | undefined) => {
    if (!o || o.disabled || disabled) return
    close()
    change(o.value)
  }
  const move = (from: number, direction: 1 | -1) => {
    const i = enabledIndex(shown, from, direction)
    if (i < 0) return
    setActive(i)
    panelRef.current
      ?.querySelector(`#${CSS.escape(optId(i))}`)
      ?.scrollIntoView({ block: "nearest" })
  }
  const onListKey = (e: KeyboardEvent) => {
    // A palette or parent form must not interpret a picker keystroke.
    e.stopPropagation()
    if (e.nativeEvent.isComposing) return
    if (e.key === "Tab") {
      // Move Tab's starting point back from the portal to the field.
      close()
      return
    }
    if (e.key === "Escape") close()
    else if (e.key === "ArrowDown") move(active + 1, 1)
    else if (e.key === "ArrowUp") move(active < 0 ? shown.length - 1 : active - 1, -1)
    else if (e.key === "Enter" || (e.key === " " && !canSearch && !editable)) {
      if (editable && active < 0) close()
      else pick(shown[active])
    } else if (canSearch || editable) return
    else if (e.key === "Home") move(0, 1)
    else if (e.key === "End") move(shown.length - 1, -1)
    else if (e.key.length === 1) {
      const matches = (o: Opt) =>
        !o.disabled && o.label.toLowerCase().startsWith(e.key.toLowerCase())
      const next = shown.findIndex((o, i) => i > active && matches(o))
      move(next >= 0 ? next : shown.findIndex(matches), 1)
    } else return
    e.preventDefault()
  }
  const trigger = {
    id,
    title,
    disabled,
    "data-picker": "",
    "aria-controls": open ? listId : undefined,
    "aria-expanded": open,
    "aria-label": ariaLabel,
    "aria-describedby": describedBy,
    "data-invalid": invalid === true || invalid === "true" ? "" : undefined,
    className: cn(
      "h-9 min-w-0 rounded-md border bg-transparent px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-invalid:border-danger",
      editable ? "w-full pr-9" : "inline-flex items-center justify-between gap-2",
      className,
    ),
  }
  return (
    <>
      {editable ? (
        <div className="relative min-w-0">
          <input
            {...trigger}
            ref={(node) => {
              triggerRef.current = node
            }}
            role="combobox"
            aria-autocomplete="list"
            aria-invalid={invalid}
            aria-activedescendant={open && shown[active] ? optId(active) : undefined}
            name={name}
            form={form}
            value={current}
            placeholder={placeholder || "Choose or type a value"}
            maxLength={maxLength}
            required={required}
            autoComplete="off"
            onClick={() => (open ? close() : show())}
            onChange={(e) => {
              const next = e.target.value
              change(next)
              setQuery(next)
              setActive(-1)
              setOpen(true)
            }}
            onKeyDown={(e) => {
              if (open) onListKey(e)
              else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                show()
                setActive(
                  e.key === "ArrowDown"
                    ? opts.findIndex((o) => !o.disabled)
                    : enabledIndex(opts, opts.length - 1, -1),
                )
              }
            }}
          />
          <ChevronDown
            className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
        </div>
      ) : (
        <>
          <button
            {...trigger}
            ref={(node) => {
              triggerRef.current = node
            }}
            type="button"
            aria-haspopup="listbox"
            onClick={() => (open ? close() : show())}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (open) {
                onListKey(e)
                return
              }
              if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
                e.preventDefault()
                show()
              }
            }}
          >
            <span className={cn("truncate", !selected?.value && "text-muted-foreground")}>
              {selected?.label || placeholder || "Choose…"}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
          {name && <input type="hidden" name={name} value={current} form={form} />}
        </>
      )}
      <Floating
        anchor={triggerRef}
        panelRef={panelRef}
        open={open}
        onClose={() => close(false)}
        minWidth={176}
        className="flex w-max flex-col overflow-hidden p-1"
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
                setActive(enabledIndex(filterOptions(opts, e.target.value), 0, 1))
              }}
              onKeyDown={onListKey}
              className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
        )}
        <div
          id={listId}
          role="listbox"
          tabIndex={canSearch || editable ? -1 : 0}
          aria-label={ariaLabel ?? "Options"}
          aria-activedescendant={
            !canSearch && !editable && shown[active] ? optId(active) : undefined
          }
          onKeyDown={canSearch ? undefined : onListKey}
          className="min-h-0 max-h-64 overflow-y-auto overscroll-contain outline-none"
        >
          {shown.map((o, i) => (
            <div
              key={`${o.value}-${i}`}
              id={optId(i)}
              role="option"
              aria-selected={o.value === current}
              aria-disabled={o.disabled || undefined}
              data-highlighted={i === active ? "" : undefined}
              data-disabled={o.disabled ? "" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onPointerMove={(e) => {
                if (e.pointerType !== "touch" && !o.disabled) setActive(i)
              }}
              onClick={() => pick(o)}
              className={cn(
                dropdownRow,
                "justify-between gap-3",
                !o.value && "text-muted-foreground",
              )}
            >
              <span className="truncate">{o.label}</span>
              {o.value === current && <Check className="size-4 shrink-0" aria-hidden />}
            </div>
          ))}
          {!shown.length && (
            <p className="px-2 py-3 text-center text-sm text-muted-foreground">
              {editable ? (current ? "Use the typed value" : "Type a new value") : "No matches"}
            </p>
          )}
        </div>
      </Floating>
    </>
  )
}
