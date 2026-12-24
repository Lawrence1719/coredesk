"use client"

import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { Select } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { changeReminder, markNotificationsRead } from "@/app/actions/notifications"

export function ReadAction({
  memberId,
  id,
  link,
  disabled = false,
  title,
}: {
  memberId: string
  id?: string
  link?: string | null
  disabled?: boolean
  title?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState(false)
  const label = !id ? "Mark all read" : link ? "Open" : "Mark read"
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant={id ? "quiet" : "ghost"}
        size="sm"
        aria-label={title ? label + ": " + title : label}
        disabled={disabled || pending}
        onClick={() =>
          start(async () => {
            setError(false)
            try {
              await markNotificationsRead(memberId, id ? [id] : "all")
              router.refresh()
              if (link) router.push(link)
            } catch {
              setError(true)
            }
          })
        }
      >
        {label}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-danger">
          Couldn’t update. Reload and try again.
        </span>
      )}
    </div>
  )
}

export function ReminderControl({
  memberId,
  kind,
  label,
  hidden,
  until,
  compact = false,
}: {
  memberId: string
  kind: string
  label: string
  hidden: boolean
  until: string | null
  compact?: boolean
}) {
  const [pending, start] = useTransition()
  const [error, setError] = useState(false)
  return (
    <div className="grid justify-items-end gap-1">
      <Select
        aria-label={label + " reminder"}
        value={hidden ? "off" : until ? "paused" : "show"}
        disabled={pending}
        className={cn("max-w-full bg-background px-2", compact && "w-24 sm:w-28")}
        onChange={(e) => {
          const choice = e.target.value
          start(async () => {
            setError(false)
            try {
              await changeReminder(memberId, kind, choice)
            } catch {
              setError(true)
            }
          })
        }}
      >
        <option value="show">{compact ? "Snooze…" : "On"}</option>
        {until && (
          <option value="paused" disabled>
            Until {until}
          </option>
        )}
        <option value="tomorrow">Until tomorrow</option>
        <option value="week">For 7 days</option>
        <option value="off">Off</option>
      </Select>
      {error && (
        <span role="alert" className="text-xs text-danger">
          Couldn’t save. Reload and try again.
        </span>
      )}
    </div>
  )
}
