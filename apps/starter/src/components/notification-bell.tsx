"use client"

import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@templates/ui/dropdown"
import { EmptyState, ErrorState, LoadingState } from "@templates/ui/states"
import { Bell } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"

import { getInbox, getUnreadCount, markNotificationsRead } from "@/app/actions/notifications"

import { timeAgo } from "./time-ago"

const POLL_MS = 60_000

type Preview = Awaited<ReturnType<typeof getInbox>>
export function NotificationBell({
  initialUnread,
  pause,
  memberId,
}: {
  initialUnread: number
  pause: string | null
  memberId: string
}) {
  const router = useRouter()
  const path = usePathname()
  const [expanded, setExpanded] = useState(false)
  const [unread, setUnread] = useState(initialUnread)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [failed, setFailed] = useState(false)
  const items = preview?.items
  useEffect(() => setUnread(initialUnread), [initialUnread])

  // Reuse the visible-tab poll to pick up a pause or early resume in another session.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return
      if (path === "/notifications") {
        router.refresh()
        return
      }
      getUnreadCount().then(
        (r) => {
          if (r.memberId === memberId && r.pause === pause) setUnread(r.unread)
          else router.refresh()
        },
        () => {},
      )
    }
    const id = setInterval(tick, POLL_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [memberId, router, path, pause])

  const load = useCallback(async () => {
    setPreview(null)
    setFailed(false)
    try {
      const inbox = await getInbox()
      if (inbox.memberId !== memberId) {
        router.refresh()
        return
      }
      setPreview(inbox)
      setUnread(inbox.unread)
    } catch {
      setFailed(true)
    }
  }, [memberId, router])

  async function read(ids: string[] | "all", link?: string | null) {
    try {
      await markNotificationsRead(memberId, ids)
      router.refresh()
      if (link) {
        setExpanded(false)
        router.push(link)
      } else await load()
    } catch {
      setFailed(true)
    }
  }

  function open(n: Preview["items"][number]) {
    if (!n.readAt) return read([n.id], n.link)
    if (n.link) {
      setExpanded(false)
      router.push(n.link)
    }
  }
  return (
    <Dropdown
      open={expanded}
      onOpenChange={(o) => {
        setExpanded(o)
        if (o) void load()
      }}
    >
      <DropdownTrigger asChild>
        <Button
          variant="quiet"
          size="icon"
          className="relative"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] leading-4 font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownTrigger>
      <DropdownContent
        align="end"
        className="w-80 max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[calc(100vw-1rem)] overflow-y-auto p-0"
      >
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">Notifications</p>
          {unread > 0 && (
            <DropdownItem
              asChild
              className="p-0 text-xs"
              onSelect={(e) => {
                e.preventDefault()
                void read("all")
              }}
            >
              <button type="button" className="text-xs text-muted-foreground hover:text-foreground">
                Mark all read
              </button>
            </DropdownItem>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {preview?.reminders.map((r) => (
            <DropdownItem key={r.kind} asChild className="rounded-none px-3 py-2">
              <Link
                href={r.href}
                className="flex items-center justify-between border-b px-3 py-2 text-sm font-medium text-blue-700 hover:bg-accent dark:text-blue-300"
              >
                {r.label}
                <span>{r.count}</span>
              </Link>
            </DropdownItem>
          ))}
          {failed ? (
            <ErrorState
              compact
              title="Couldn’t load updates"
              actions={
                <DropdownItem
                  onSelect={(event) => {
                    event.preventDefault()
                    void load()
                  }}
                >
                  Try again
                </DropdownItem>
              }
            />
          ) : !items ? (
            <LoadingState layout="updates" label="Loading updates…" />
          ) : items.length === 0 ? (
            <EmptyState compact title="No notifications yet." />
          ) : (
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <DropdownItem
                    asChild
                    className="rounded-none px-3 py-2.5"
                    onSelect={(e) => {
                      e.preventDefault()
                      void open(n)
                    }}
                  >
                    <button
                      type="button"
                      className="flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-accent"
                    >
                      <span
                        className={cn(
                          "mt-1.5 size-2 shrink-0 rounded-full",
                          n.readAt ? "bg-transparent" : "bg-chart-1",
                        )}
                        aria-label={n.readAt ? undefined : "Unread"}
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <span className={cn("block text-sm", !n.readAt && "font-medium")}>
                          {n.title}
                        </span>
                        {n.body && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {n.body}
                          </span>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {timeAgo(new Date(n.createdAt))}
                        </span>
                      </span>
                    </button>
                  </DropdownItem>
                </li>
              ))}
            </ul>
          )}
        </div>
        <DropdownItem asChild className="justify-center rounded-none py-2 text-xs">
          <Link
            href="/notifications"
            className="block border-t px-3 py-2 text-center text-xs text-muted-foreground hover:text-foreground"
          >
            Notification Center
          </Link>
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  )
}
