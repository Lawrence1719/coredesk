import type { ComponentProps } from "react"

import { cn } from "./cn"

const control =
  "h-9 rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

export function Field({
  label,
  hint,
  className,
  ...props
}: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className={cn("grid gap-1.5 text-sm", className)}>
      <span className="font-medium">{label}</span>
      <input className={control} {...props} />
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

/** The app's own dropdown (searchable, same look everywhere). */
export { Select, type SelectChange, type SelectProps } from "./select"

/** The browser's select, for the rare place a native control is wanted. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(control, "px-2", className)} {...props} />
}

export function ErrorText({ children }: { children?: string | null }) {
  if (!children) return null
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  )
}
