"use client"

import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { cn } from "./cn"
import { dropdownPanel } from "./dropdown-styles"

/**
 * A panel pinned to a trigger (a dropdown list, a calendar), rendered in a
 * portal so scrolling tables and cards never clip it. Opens below the
 * trigger, or above when there's no room. Inside a dialog it renders into
 * the dialog, so it stays clickable there.
 */
export function Floating({
  anchor,
  open,
  onClose,
  children,
  minWidth = 0,
  matchWidth = true,
  className,
  panelRef,
  id,
  role,
  label,
}: {
  anchor: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  children: ReactNode
  minWidth?: number
  /** Be at least as wide as the trigger. */
  matchWidth?: boolean
  className?: string
  panelRef: RefObject<HTMLDivElement | null>
  id?: string
  role?: string
  label?: string
}) {
  const [style, setStyle] = useState<CSSProperties>({ position: "fixed", visibility: "hidden" })
  const [container, setContainer] = useState<Element | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    setContainer(anchor.current?.closest("[role=dialog],[role=alertdialog]") ?? document.body)
  }, [open, anchor])

  useLayoutEffect(() => {
    if (!open || !container) return
    const place = () => {
      const el = anchor.current
      const panel = panelRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const h = panel?.scrollHeight ?? 0
      const limit = window.innerWidth - 16
      const w = Math.min(limit, Math.max(matchWidth ? r.width : 0, minWidth))
      const below = window.innerHeight - r.bottom
      // Right-align wider panels when starting at the trigger would
      // spill past the enclosing dialog. Stay inside the viewport either way.
      const width = Math.max(w, panel?.offsetWidth ?? 0)
      const edge =
        container === document.body ? window.innerWidth : container.getBoundingClientRect().right
      const start = r.left + width > edge - 8 && r.right - width >= 8 ? r.right - width : r.left
      const up = below < h + 16 && r.top > below
      const left = Math.max(8, Math.min(start, window.innerWidth - width - 8))
      const available = Math.max(0, (up ? r.top : below) - 12)
      setStyle({
        position: "fixed",
        left,
        top: up ? undefined : r.bottom + 4,
        bottom: up ? window.innerHeight - r.top + 4 : undefined,
        maxHeight: available,
        minWidth: w,
        maxWidth: limit,
        zIndex: 95,
      })
    }
    place()
    const observer = new ResizeObserver(place)
    if (panelRef.current) observer.observe(panelRef.current)
    if (anchor.current) observer.observe(anchor.current)
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
    }
  }, [open, container, anchor, panelRef, minWidth, matchWidth])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (panelRef.current?.contains(t) || anchor.current?.contains(t)) return
      onClose()
    }
    document.addEventListener("pointerdown", onDown, true)
    return () => document.removeEventListener("pointerdown", onDown, true)
  }, [open, onClose, anchor, panelRef])

  if (!open || !container) return null
  return createPortal(
    <div
      data-floating=""
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          onClose()
          anchor.current?.focus()
        }
      }}
      ref={panelRef}
      id={id}
      role={role}
      aria-label={label}
      style={style}
      className={cn(dropdownPanel, "overflow-y-auto overscroll-contain", className)}
    >
      {children}
    </div>,
    container,
  )
}

/** Fires `onReset` when the surrounding form is reset, so custom fields can follow along. */
export function useFormReset(ref: RefObject<HTMLElement | null>, onReset: () => void) {
  useEffect(() => {
    const form = ref.current?.closest("form")
    if (!form) return
    const handler = () => setTimeout(onReset, 0)
    form.addEventListener("reset", handler)
    return () => form.removeEventListener("reset", handler)
  }, [ref, onReset])
}
