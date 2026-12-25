"use client"

import { type ReactNode, useId } from "react"
import { cn } from "./cn"
import { DatePicker } from "./date-picker"
import { DateTimePicker } from "./date-time-picker"
import { FormActions, useFieldError } from "./form-actions"
import { Select, type SelectProps } from "./select"

export { ActionForm, CancelButton, FormActions, SubmitButton } from "./form-actions"
export { Select, type SelectChange, type SelectProps } from "./select"

/** Labeled inputs with inline errors, shared by the module forms. */
export const control =
  "w-full min-w-0 rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-danger"

export function Labeled({
  id: providedId,
  label,
  error,
  hint,
  className,
  children,
}: {
  id?: string
  label: string
  error?: string
  hint?: string
  className?: string
  children: (id: string, describedBy?: string) => ReactNode
}) {
  const generatedId = useId()
  const id = providedId ?? generatedId
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined
  return (
    <div
      data-field-error={error ? "" : undefined}
      className={cn("grid min-w-0 content-start gap-1.5 text-sm", className)}
    >
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children(id, describedBy)}
      {error ? (
        <span id={`${id}-err`} className="text-xs text-danger">
          {error}
        </span>
      ) : (
        hint && (
          <span id={`${id}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </span>
        )
      )}
    </div>
  )
}

function inputPlaceholder({ type, inputMode }: React.ComponentProps<"input">, label: string) {
  if (type === "email") return "name@example.com"
  if (type === "tel") return "e.g. +63 9XX XXX XXXX"
  if (inputMode === "decimal") return "0.00"
  if (type === "number" || inputMode === "numeric") return "Enter a number"
  if (!type || type === "text" || type === "search") return label
}

export function Input({
  label,
  error: fieldError,
  hint,
  className,
  ...props
}: React.ComponentProps<"input"> & { label: string; error?: string; hint?: string }) {
  const error = useFieldError(props.name, fieldError)
  return (
    <Labeled id={props.id} label={label} error={error} hint={hint} className={className}>
      {(id, d) =>
        props.type === "date" ? (
          // Same calendar in every browser; posts "YYYY-MM-DD" under `name` like the native one.
          <DatePicker
            id={id}
            aria-invalid={!!error || undefined}
            aria-describedby={d}
            name={props.name}
            value={props.value as string | undefined}
            defaultValue={props.defaultValue as string | undefined}
            min={props.min as string | undefined}
            max={props.max as string | undefined}
            disabled={props.disabled}
            placeholder={props.placeholder}
            clearable={!props.required}
            onChange={
              props.onChange
                ? (e) => props.onChange?.(e as unknown as React.ChangeEvent<HTMLInputElement>)
                : undefined
            }
            className="w-full"
          />
        ) : (
          <input
            id={id}
            aria-invalid={!!error || undefined}
            aria-describedby={d}
            className={cn(control, "h-9")}
            {...props}
            placeholder={props.placeholder || inputPlaceholder(props, label)}
          />
        )
      }
    </Labeled>
  )
}

export function DateTimeField({
  label,
  name,
  error: fieldError,
  className,
}: {
  label: string
  name: string
  error?: string
  className?: string
}) {
  const error = useFieldError(name, fieldError)
  return (
    <Labeled label={label} error={error} className={className}>
      {(id, describedBy) => (
        <DateTimePicker
          id={id}
          label={label}
          name={name}
          aria-invalid={!!error}
          aria-describedby={describedBy}
        />
      )}
    </Labeled>
  )
}

export function Choice({
  label,
  hint,
  error: fieldError,
  className,
  children,
  ...props
}: SelectProps & { label: string; error?: string; hint?: string }) {
  const error = useFieldError(props.name, fieldError)
  return (
    <Labeled id={props.id} label={label} hint={hint} error={error} className={className}>
      {(id, d) => (
        <Select
          id={id}
          aria-invalid={!!error || undefined}
          aria-describedby={d}
          className="w-full"
          {...props}
        >
          {children}
        </Select>
      )}
    </Labeled>
  )
}

export { Input as Field }
export function Textarea({
  label,
  hint,
  error: fieldError,
  className,
  ...props
}: React.ComponentProps<"textarea"> & { label: string; hint?: string; error?: string }) {
  const error = useFieldError(props.name, fieldError)
  return (
    <Labeled id={props.id} label={label} hint={hint} error={error} className={className}>
      {(id, d) => (
        <textarea
          {...props}
          placeholder={props.placeholder || "Enter details"}
          id={id}
          aria-invalid={!!error || undefined}
          aria-describedby={d}
          className={cn(control, "py-2")}
        />
      )}
    </Labeled>
  )
}

/** Keep feedback and final actions out of the field grid, even in a narrow dialog. */
export function FormFooter({
  children,
  error,
  saved,
}: {
  children: ReactNode
  error?: string | null
  saved?: boolean
}) {
  return (
    <div className="@container col-span-full grid min-w-0 gap-3 border-t pt-4">
      <ErrorText>{error}</ErrorText>
      <FormActions className="justify-end gap-2 @max-[26rem]:[&>button:only-of-type]:w-full @max-[15rem]:[&>button]:w-full">
        {saved && (
          <span role="status" className="text-sm text-success">
            Saved
          </span>
        )}
        {children}
      </FormActions>
    </div>
  )
}

export function ErrorText({ children }: { children?: string | null }) {
  if (!children) return null
  return (
    <p role="alert" tabIndex={-1} className="text-sm text-danger">
      {children}
    </p>
  )
}
