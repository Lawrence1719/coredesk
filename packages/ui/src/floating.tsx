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
    const a = anchor.current
    setContainer(a?.closest("[role=dialog],[role=alertdialog]") ?? document.body)
    const place = () => {
      const el = anchor.current
      const panel = panelRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const h = panel?.offsetHeight ?? 0
      const w = Math.max(matchWidth ? r.width : 0, minWidth)
      const below = window.innerHeight - r.bottom
      const up = below < h + 8 && r.top > below
      const left = Math.min(
        Math.max(8, r.left),
        window.innerWidth - Math.max(w, panel?.offsetWidth ?? 0) - 8,
      )
      setStyle({
        position: "fixed",
        left,
        top: up ? Math.max(8, r.top - h - 4) : r.bottom + 4,
        minWidth: w,
        maxWidth: "calc(100vw - 16px)",
        zIndex: 95,
      })
    }
    place()
    // Measure again once the panel has rendered its content.
    const raf = requestAnimationFrame(place)
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
    }
  }, [open, anchor, panelRef, minWidth, matchWidth])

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
      ref={panelRef}
      id={id}
      role={role}
      aria-label={label}
      style={style}
      className={`rounded-md border bg-background shadow-lg motion-safe:animate-pop-in ${className ?? ""}`}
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
