"use client"

import { Button } from "@templates/ui/button"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { retryDeliveryAction } from "@/app/actions/events"

export function RetryDelivery({ eventId, subscriber }: { eventId: string; subscriber: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await retryDeliveryAction(eventId, subscriber)
            if (r.ok) router.refresh()
            else setError(r.error)
          })
        }
      >
        Retry
      </Button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </>
  )
}
