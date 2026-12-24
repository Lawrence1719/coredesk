import { EmptyState } from "@templates/ui/states"
import { SearchX } from "lucide-react"
import Link from "next/link"

export default function NotFound() {
  return (
    <main>
      <EmptyState
        className="py-24"
        icon={<SearchX />}
        title={<h1 className="text-lg">We couldn’t find that page</h1>}
        description="It may have been moved or deleted, or the link has a typo."
        actions={
          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Go to the dashboard
          </Link>
        }
      />
    </main>
  )
}
