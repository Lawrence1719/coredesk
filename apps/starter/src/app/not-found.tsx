import { SearchX } from "lucide-react"
import Link from "next/link"

export default function NotFound() {
  return (
    <main className="mx-auto grid max-w-md place-items-center gap-4 px-4 py-24 text-center">
      <span
        className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"
        aria-hidden
      >
        <SearchX className="size-5" />
      </span>
      <div className="grid gap-1.5">
        <h1 className="text-lg font-semibold">We couldn't find that page</h1>
        <p className="text-sm text-muted-foreground">
          It may have been moved or deleted, or the link has a typo.
        </p>
      </div>
      <Link
        href="/dashboard"
        className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
      >
        Go to the dashboard
      </Link>
    </main>
  )
}
