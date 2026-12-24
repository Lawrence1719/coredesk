"use client"

import * as D from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import { Button } from "./button"

import { cn } from "./cn"

export const Sheet = D.Root
export const SheetTrigger = D.Trigger
export const SheetClose = D.Close

/** Slide-in panel from the left (mobile nav, filters). */
export function SheetContent({
  title,
  className,
  children,
  ...p
}: ComponentProps<typeof D.Content> & { title: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-black/40" />
      <D.Content
        onEscapeKeyDown={escapePicker}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r bg-sidebar shadow-xl outline-none",
          className,
        )}
        {...p}
      >
        <D.Title className="sr-only">{title}</D.Title>
        <D.Description className="sr-only">{title}</D.Description>
        {children}
      </D.Content>
    </D.Portal>
  )
}

// Radix receives Escape in capture, before a nested picker. Leave the
// dialog open while the listbox, calendar or editable field handles it.
function escapePicker(e: KeyboardEvent) {
  if (
    e.target instanceof Element &&
    e.target.closest("[data-floating], [data-picker][aria-expanded=true]")
  )
    e.preventDefault()
}

export const Dialog = D.Root
export function DialogContent({
  title,
  className,
  children,
  ...p
}: ComponentProps<typeof D.Content> & { title: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-black/40" />
      <D.Content
        onEscapeKeyDown={escapePicker}
        className={cn(
          "fixed top-[15vh] inset-x-0 mx-auto z-50 w-[calc(100vw-2rem)] max-w-lg overflow-hidden rounded-xl border bg-background shadow-2xl outline-none",
          className,
        )}
        {...p}
      >
        <D.Title className="sr-only">{title}</D.Title>
        <D.Description className="sr-only">{title}</D.Description>
        {children}
      </D.Content>
    </D.Portal>
  )
}

export const DialogTrigger = D.Trigger
export const DialogClose = D.Close

type PanelProps = {
  title: string
  description?: string
  icon?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
  busy?: boolean
  dismissOnOutsideClick?: boolean
  /** For controlled panels launched without a DialogTrigger or SheetTrigger. */
  returnFocus?: () => HTMLElement | null
}

/** Form panels keep the heading and optional actions in view as the body scrolls. */
function PanelContent({
  drawer,
  title,
  description,
  icon,
  children,
  footer,
  className,
  busy,
  dismissOnOutsideClick,
  returnFocus,
}: PanelProps & { drawer: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-black/40" />
      <D.Content
        {...(!description && { "aria-describedby": undefined })}
        aria-busy={busy}
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.()
          if (target?.isConnected) {
            event.preventDefault()
            target.focus({ preventScroll: true })
          }
        }}
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault()
          else escapePicker(e)
        }}
        onPointerDownOutside={(e) => {
          if (busy || !dismissOnOutsideClick) e.preventDefault()
        }}
        className={cn(
          "fixed z-50 flex flex-col overflow-hidden bg-background shadow-2xl outline-none",
          drawer
            ? "inset-y-0 right-0 w-full max-w-md border-l motion-safe:animate-drawer-in"
            : "inset-0 m-auto h-fit max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg rounded-xl border motion-safe:animate-pop-in",
          className,
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b py-3 pr-3 pl-4 sm:pl-5">
          <div className="min-w-0">
            <D.Title className="flex items-center gap-2 font-semibold [overflow-wrap:anywhere] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
              {icon}
              <span className="line-clamp-2">{title}</span>
            </D.Title>
            {description && (
              <D.Description className="mt-0.5 line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                {description}
              </D.Description>
            )}
          </div>
          <D.Close asChild>
            <Button
              type="button"
              size="icon"
              variant="quiet"
              aria-label="Close"
              disabled={busy}
              className="shrink-0"
            >
              <X />
            </Button>
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {children}
        </div>
        {footer && <div className="shrink-0 border-t p-4 sm:px-5">{footer}</div>}
      </D.Content>
    </D.Portal>
  )
}

export function ModalContent(props: PanelProps) {
  return <PanelContent {...props} drawer={false} />
}

export function DrawerContent(props: PanelProps) {
  return <PanelContent {...props} drawer />
}
