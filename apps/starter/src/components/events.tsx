"use client"

import { Button } from "@templates/ui/button"
import { ConfirmButton } from "@templates/ui/confirm"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { retryDeliveryAction } from "@/app/actions/events"

export function RetryDelivery({
  orgId,
  eventId,
  subscriber,
  attempts,
}: {
  orgId: string
  eventId: string
  subscriber: string
  attempts: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <ConfirmButton
        confirmation={{
          title: "Retry delivery?",
          description: `This runs only ${subscriber} again. Check the original record first to avoid repeating completed work.`,
          confirmLabel: "Retry delivery",
        }}
        variant="ghost"
        size="sm"
        disabled={pending}
        onConfirm={() =>
          start(async () => {
            setError(null)
            const r = await retryDeliveryAction(orgId, eventId, subscriber, attempts)
            if (!r.ok) setError(r.error)
            router.refresh()
          })
        }
      >
        Retry
      </ConfirmButton>
      {error && <span className="text-xs text-danger">{error}</span>}
    </>
  )
}
