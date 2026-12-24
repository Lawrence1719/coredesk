"use client"

import * as D from "@radix-ui/react-dropdown-menu"
import { Check } from "lucide-react"
import type { ComponentProps } from "react"

import { cn } from "./cn"
import { dropdownPanel, dropdownRow } from "./dropdown-styles"

export const Dropdown = D.Root
export const DropdownTrigger = D.Trigger
export const DropdownLabel = ({ className, ...p }: ComponentProps<typeof D.Label>) => (
  <D.Label className={cn("px-2 py-1.5 text-xs text-muted-foreground", className)} {...p} />
)
export const DropdownSeparator = () => <D.Separator className="-mx-1 my-1 h-px bg-border" />

export function DropdownContent({ className, ...p }: ComponentProps<typeof D.Content>) {
  return (
    <D.Portal>
      <D.Content
        sideOffset={4}
        collisionPadding={8}
        className={cn(
          dropdownPanel,
          "z-50 min-w-48 max-w-[calc(100vw-1rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain p-1",
          className,
        )}
        {...p}
      />
    </D.Portal>
  )
}

export function DropdownItem({ className, ...p }: ComponentProps<typeof D.Item>) {
  return (
    <D.Item
      className={cn(dropdownRow, "[&_svg]:size-4 [&_svg]:text-muted-foreground", className)}
      {...p}
    />
  )
}

export function DropdownCheckboxItem({
  children,
  className,
  ...props
}: ComponentProps<typeof D.CheckboxItem>) {
  return (
    <D.CheckboxItem {...props} className={cn(dropdownRow, "gap-2", className)}>
      <span className="grid size-4 place-items-center rounded border">
        <D.ItemIndicator>
          <Check className="size-3.5" />
        </D.ItemIndicator>
      </span>
      {children}
    </D.CheckboxItem>
  )
}
