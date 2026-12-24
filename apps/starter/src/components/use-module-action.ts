"use client"

import { isNavigation, toast } from "@templates/ui/toast"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"

type ModuleResult =
  | { ok: true; pendingReview?: string; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

function succeeded<R extends ModuleResult>(result: R): result is R & { ok: true } {
  return result.ok
}

export function validation(result: ModuleResult | null) {
  const failure = result && !result.ok ? result : null
  const errors: Record<string, string> = Object.fromEntries(
    Object.entries(failure?.fieldErrors ?? {}).filter(([, message]) => message.trim()),
  )
  return { errors, formError: failure && !Object.keys(errors).length ? failure.error : null }
}

/** One independent submission per editor. Domain actions still authorize and validate every write. */
export function useModuleAction<R extends ModuleResult>() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const inFlight = useRef(false)
  const [result, setResult] = useState<R | null>(null)
  function submit(run: () => Promise<R>, onOk?: (r: R & { ok: true }) => void) {
    // Cover the gap before React commits disabled controls, including keyboard submits.
    if (pending || inFlight.current) return
    inFlight.current = true
    setResult(null)
    start(async () => {
      let next: R
      try {
        next = await run()
      } catch (error) {
        if (isNavigation(error)) throw error
        toast.error(error)
        return
      } finally {
        inFlight.current = false
      }
      setResult(next)
      if (!succeeded(next)) return
      if (next.pendingReview) {
        toast.success("Sent for review. No money or stock has changed.")
        router.push("/approvals")
        return
      }
      onOk?.(next)
      router.refresh()
    })
  }
  return {
    pending,
    submit,
    result,
    ...validation(result),
    ok: !!result?.ok && !result.pendingReview,
    message: result?.ok ? result.message : undefined,
    reset: () => setResult(null),
  }
}
