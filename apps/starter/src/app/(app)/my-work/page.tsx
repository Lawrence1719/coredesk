import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { EmptyState } from "@templates/ui/states"
import {
  ArrowRight,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Search,
  Stamp,
  X,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { loadMyWork, type WorkType } from "@/lib/my-work"

export const metadata: Metadata = { title: "My Work" }

const labels = { all: "All", tasks: "Tasks", review: "To review", complete: "To complete" }
const icons = { tasks: ClipboardList, review: Stamp, complete: CheckCheck }

function destination(type: WorkType, q: string, page = 1) {
  const params = new URLSearchParams()
  if (type !== "all") params.set("type", type)
  if (q) params.set("q", q)
  if (page > 1) params.set("page", String(page))
  return params.size ? "/my-work?" + params : "/my-work"
}

export default async function MyWorkPage({ searchParams }: PageProps<"/my-work">) {
  const { rows, counts, type, tabs, q, page, pages, total } = await loadMyWork(await searchParams)
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6">
      <PageHeader
        title="My Work"
        description="Your open tasks, decisions and approved transactions."
        actions={
          <form
            action="/my-work"
            role="search"
            aria-label="Search my work"
            className="flex h-9 w-full min-w-0 items-center rounded-md border focus-within:ring-2 focus-within:ring-ring sm:w-72"
          >
            {type !== "all" && <input name="type" type="hidden" value={type} />}
            <input
              key={q}
              type="search"
              name="q"
              maxLength={120}
              defaultValue={q}
              aria-label="Search my work"
              placeholder="Search my work"
              className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
            />
            <button
              type="submit"
              aria-label="Search"
              className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2"
            >
              <Search aria-hidden className="size-4" />
            </button>
          </form>
        }
      />
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <nav
          aria-label="Work type"
          className="flex flex-wrap justify-between gap-x-2 border-b sm:justify-start sm:gap-x-7"
        >
          {tabs.map((tab) => (
            <Link
              key={tab}
              href={destination(tab, q)}
              prefetch={false}
              aria-current={tab === type ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1 border-b-2 border-transparent py-3 text-xs min-[375px]:text-sm sm:gap-1.5 font-medium text-muted-foreground hover:text-foreground",
                tab === type &&
                  "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300",
              )}
            >
              {labels[tab]} <span className="text-xs tabular-nums">{counts[tab]}</span>
            </Link>
          ))}
        </nav>
        {q && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="min-w-0 [overflow-wrap:anywhere]">Results for “{q}”</p>
            <Link
              className="inline-flex items-center gap-1 text-muted-foreground hover:underline"
              href={destination(type, "")}
            >
              <X aria-hidden className="size-4" />
              Clear search
            </Link>
          </div>
        )}
        {rows.length ? (
          <ul className="divide-y rounded-xl border" aria-label="Work items">
            {rows.map((row) => {
              const Icon = icons[row.type]
              return (
                <li key={row.href} className="first:rounded-t-xl last:rounded-b-xl">
                  {/* Native navigation sets :target on the exact decision or completion. */}
                  <a
                    href={row.href}
                    className="group flex min-w-0 items-start gap-3 rounded-[inherit] px-4 py-4 text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:items-center sm:px-5"
                  >
                    <Icon
                      aria-hidden
                      className={cn(
                        "mt-0.5 size-4 shrink-0 sm:mt-0 sm:size-5",
                        row.type === "tasks"
                          ? "text-muted-foreground"
                          : row.type === "review"
                            ? "text-blue-700 dark:text-blue-300"
                            : "text-success",
                      )}
                    />
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <p className="font-medium">{row.title}</p>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm">
                          {row.detail}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs sm:flex-col sm:items-end sm:text-sm">
                        <span
                          className={cn(
                            "text-muted-foreground",
                            row.rank === 0 && "font-medium text-danger",
                            row.rank === 1 && "font-medium text-foreground",
                          )}
                        >
                          {row.when}
                        </span>
                        <span className="flex items-center gap-1 font-medium text-blue-700 group-hover:underline dark:text-blue-300">
                          {row.action}
                          <ArrowRight aria-hidden className="size-3.5" />
                        </span>
                      </div>
                    </div>
                  </a>
                </li>
              )
            })}
          </ul>
        ) : (
          <EmptyState
            className="rounded-xl border"
            icon={q ? <Search /> : <CircleCheck className="text-success" />}
            title={
              <h2>
                {q ? "No matching work" : total ? "Nothing in this view" : "You’re all caught up"}
              </h2>
            }
            description={
              !q && !total ? "New work will appear here when it needs your attention." : undefined
            }
            actions={
              q || total ? (
                <Link href="/my-work" className="underline underline-offset-4">
                  Show all work
                </Link>
              ) : undefined
            }
          />
        )}
        {pages > 1 && (
          <nav aria-label="Work pages" className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">
              Page {page} of {pages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={destination(type, q, page - 1)}
                  className="inline-flex h-9 items-center gap-1 rounded-md border px-2 hover:bg-accent"
                >
                  <ChevronLeft aria-hidden className="size-4" />
                  Previous
                </Link>
              )}
              {page < pages && (
                <Link
                  href={destination(type, q, page + 1)}
                  className="inline-flex h-9 items-center gap-1 rounded-md border px-2 hover:bg-accent"
                >
                  Next
                  <ChevronRight aria-hidden className="size-4" />
                </Link>
              )}
            </div>
          </nav>
        )}
      </div>
    </div>
  )
}
