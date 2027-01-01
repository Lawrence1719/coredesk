"use client"

import { LoaderCircle } from "lucide-react"
import { type ComponentProps, createContext, useContext, useEffect, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
import { Button } from "./button"
import { cn } from "./cn"

type FieldErrors = Record<string, string>
const FormContext = createContext<{ pending: boolean; submitter?: string; errors?: FieldErrors }>({
  pending: false,
})

export function useFieldError(name?: string, explicit?: string) {
  const { errors } = useContext(FormContext)
  return explicit ?? (name && errors && Object.hasOwn(errors, name) ? errors[name] : undefined)
}

type ActionFormProps = Omit<ComponentProps<"form">, "ref" | "action"> & {
  pending?: boolean
  errors?: FieldErrors
}

/** Keep the native form and its submitter: some editors distinguish draft from approval by value. */
export function ActionForm({
  pending = false,
  errors,
  onSubmit,
  children,
  ...props
}: ActionFormProps) {
  const form = useRef<HTMLFormElement>(null)
  const [submitter, setSubmitter] = useState("")
  const [fallback, setFallback] = useState("")
  const submitting = useRef(false)

  useEffect(() => {
    // Local validation can fail synchronously, before a request ever starts.
    if (pending || !submitting.current || !form.current) return
    submitting.current = false
    const first = form.current.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not(:disabled),[data-invalid]:not(:disabled),[data-field-error] :is(input:not([type="hidden"]),textarea,button):not(:disabled)',
    )
    if (first) {
      first.focus()
      return
    }
    const alert = form.current.querySelector<HTMLElement>('[role="alert"]')
    if (alert) {
      if (!alert.hasAttribute("tabindex")) alert.tabIndex = -1
      alert.focus()
      return
    }
    // A cross-field or conditional rule may not have a mounted input.
    setFallback(Object.values(errors ?? {}).find(Boolean) ?? "")
  }, [pending, errors])

  return (
    <FormContext.Provider value={{ pending, submitter, errors }}>
      <form
        {...props}
        ref={form}
        aria-busy={pending}
        onSubmit={(event) => {
          if (pending) {
            event.preventDefault()
            return
          }
          submitting.current = true
          const target = (event.nativeEvent as SubmitEvent).submitter
          setSubmitter(target instanceof HTMLButtonElement ? target.value : "")
          setFallback("")
          onSubmit?.(event)
        }}
      >
        {children}
        {fallback && (
          <p role="alert" className="col-span-full text-sm text-danger">
            {fallback}
          </p>
        )}
      </form>
    </FormContext.Provider>
  )
}

type ButtonProps = Omit<ComponentProps<typeof Button>, "type">

const SLOW_PENDING_MS = 3000

export function useSlowPending(active: boolean) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!active) {
      setSlow(false)
      return
    }
    const timer = setTimeout(() => setSlow(true), SLOW_PENDING_MS)
    return () => clearTimeout(timer)
  }, [active])
  return active && slow
}

export function SubmitButton({
  pendingLabel = "Saving…",
  slowLabel = "Still working…",
  disabled,
  children,
  ...props
}: ButtonProps & { pendingLabel?: string; slowLabel?: string }) {
  const { pending: busy, submitter } = useContext(FormContext)
  const native = useFormStatus()
  const pending = busy || native.pending
  // React also marks a form pending for transitions started by a custom onSubmit.
  // Only the pressed intent should change its label, even when both buttons are locked.
  const active = pending && (submitter === undefined || submitter === String(props.value ?? ""))
  const slow = useSlowPending(active)
  return (
    <Button {...props} type="submit" disabled={pending || disabled} aria-busy={active}>
      {active ? (
        <>
          <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
          {slow ? slowLabel : pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  )
}

export function CancelButton({
  disabled,
  children = "Cancel",
  variant = "quiet",
  ...props
}: ButtonProps) {
  const { pending: busy } = useContext(FormContext)
  const native = useFormStatus()
  const pending = busy || native.pending
  return (
    <Button {...props} type="button" variant={variant} disabled={pending || disabled}>
      {children}
    </Button>
  )
}

export function FormActions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap items-center gap-3", className)} {...props} />
}
