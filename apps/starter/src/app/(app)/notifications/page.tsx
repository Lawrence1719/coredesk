import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { EmptyState } from "@templates/ui/states"
import {
  ArrowRight,
  BellRing,
  CircleCheck,
  ClockAlert,
  Search,
  Settings2,
  Stamp,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { ReadAction, ReminderControl } from "@/components/notification-actions"
import { timeAgo } from "@/components/time-ago"
import { loadCenter } from "@/lib/notification-center"

export const metadata: Metadata = { title: "Notification Center" }
const icons = { overdue: ClockAlert, reviews: Stamp, important: BellRing }
function destination(filter: string, q: string, page = 1) {
  const params = new URLSearchParams()
  if (filter !== "all") params.set("filter", filter)
  if (q) params.set("q", q)
  if (page > 1) params.set("page", String(page))
  return params.size ? "/notifications?" + params : "/notifications"
}
const linkStyle = "text-sm font-medium text-blue-700 hover:underline dark:text-blue-300"

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const { memberId, items, reminders, unread, important, hasImportant, filter, q, page, pages } =
    await loadCenter(await searchParams)
  const tabs = [
    { key: "all", label: "All" },
    { key: "unread", label: "Unread", count: unread },
    ...(hasImportant ? [{ key: "important", label: "Important", count: important }] : []),
  ]
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-7">
      <PageHeader
        title="Notification Center"
        description="Reminders and updates for this business."
        actions={
          <Link
            className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-accent"
            href="/settings/notifications"
          >
            <Settings2 aria-hidden className="size-4" />
            Notification settings
          </Link>
        }
      />
      {reminders.length > 0 && (
        <section aria-labelledby="reminders" className="grid min-w-0 grid-cols-1 gap-3">
          <h2 id="reminders" className="font-semibold">
            Reminders
          </h2>
          <ul className="divide-y rounded-xl border">
            {reminders.map((r) => {
              const Icon = icons[r.kind]
              return (
                <li
                  key={r.kind}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-5"
                >
                  <Link
                    href={r.href}
                    className="group flex min-w-0 flex-1 items-center gap-2 text-sm font-medium sm:gap-3"
                  >
                    <Icon
                      aria-hidden
                      className={cn(
                        "size-4 shrink-0 sm:size-5",
                        r.kind === "overdue" ? "text-danger" : "text-blue-700 dark:text-blue-300",
                      )}
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere] group-hover:underline">
                      {r.label}
                    </span>
                    <span className="tabular-nums text-muted-foreground">{r.count}</span>
                    <ArrowRight
                      aria-hidden
                      className="hidden size-4 text-muted-foreground sm:block"
                    />
                  </Link>
                  <ReminderControl memberId={memberId} {...r} compact />
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <section aria-labelledby="updates" className="grid min-w-0 grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="updates" className="font-semibold">
            Updates
          </h2>
          <form
            action="/notifications"
            role="search"
            aria-label="Search updates"
            className="flex h-9 w-full min-w-0 items-center rounded-md border focus-within:ring-2 focus-within:ring-ring sm:w-72"
          >
            {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            <input
              key={q}
              type="search"
              name="q"
              defaultValue={q}
              maxLength={120}
              placeholder="Search updates"
              aria-label="Search updates"
              className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
            />
            <button
              type="submit"
              aria-label="Search"
              className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <Search aria-hidden className="size-4" />
            </button>
          </form>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav aria-label="Update type" className="flex flex-wrap gap-x-5 sm:gap-x-7">
            {tabs.map((t) => (
              <Link
                key={t.key}
                prefetch={false}
                href={destination(t.key, q)}
                aria-current={filter === t.key ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 border-b-2 border-transparent py-2 text-sm font-medium text-muted-foreground hover:text-foreground",
                  filter === t.key &&
                    "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300",
                )}
              >
                {t.label}
                {t.count !== undefined && !q && (
                  <span className="text-xs tabular-nums">{t.count}</span>
                )}
              </Link>
            ))}
          </nav>
          <ReadAction memberId={memberId} disabled={!unread} />
        </div>
        {filter === "important" && (
          <p className="text-sm text-muted-foreground">Only unread business alerts appear here.</p>
        )}
        {q && (
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span className="[overflow-wrap:anywhere]">Results for “{q}”</span>
            <Link className={linkStyle} href={destination(filter, "")}>
              Clear search
            </Link>
          </div>
        )}
        {items.length === 0 ? (
          <EmptyState
            className="rounded-xl border"
            icon={q ? <Search /> : <CircleCheck className="text-success" />}
            title={
              q
                ? "No matching updates."
                : filter === "important"
                  ? "No unread business alerts."
                  : filter === "unread"
                    ? "No unread updates."
                    : "No updates yet."
            }
            actions={
              (q || filter !== "all") && (
                <Link className={linkStyle} href="/notifications">
                  Show all updates
                </Link>
              )
            }
          />
        ) : (
          <ul className="divide-y rounded-xl border" aria-label="Updates">
            {items.map((n) => (
              <li key={n.id} className="flex items-start gap-2.5 px-3 py-4 sm:gap-3 sm:px-5">
                <span
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    !n.readAt && "bg-blue-600 dark:bg-blue-400",
                  )}
                >
                  {!n.readAt && <span className="sr-only">Unread</span>}
                </span>
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1 text-sm sm:gap-4">
                  <div className="min-w-0 basis-full [overflow-wrap:anywhere] sm:flex-1">
                    <p className={cn(!n.readAt && "font-medium")}>{n.title}</p>
                    {n.body && <p className="mt-1 text-muted-foreground">{n.body}</p>}
                    <time
                      dateTime={n.createdAt.toISOString()}
                      className="mt-1 block text-xs text-muted-foreground"
                    >
                      {timeAgo(n.createdAt)}
                    </time>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {!n.readAt && <ReadAction memberId={memberId} id={n.id} title={n.title} />}
                    {n.link &&
                      (n.readAt ? (
                        <Link href={n.link} className={cn(linkStyle, "px-2.5 py-1.5")}>
                          Open
                        </Link>
                      ) : (
                        <ReadAction memberId={memberId} id={n.id} title={n.title} link={n.link} />
                      ))}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Update pages" className="flex items-center gap-4 text-sm">
            <span className="mr-auto text-muted-foreground">
              Page {page} of {pages}
            </span>
            {page > 1 && (
              <Link className={linkStyle} href={destination(filter, q, page - 1)}>
                Previous
              </Link>
            )}
            {page < pages && (
              <Link className={linkStyle} href={destination(filter, q, page + 1)}>
                Next
              </Link>
            )}
          </nav>
        )}
      </section>
    </div>
  )
}
