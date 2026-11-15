"use client"

import { Button } from "@templates/ui/button"
import { friendlyError } from "@templates/ui/errors"
import { TriangleAlert } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

/** What people see when a page breaks: plain words, a retry, and a way home. */
export function ErrorView({
  error,
  retry,
  home = "/dashboard",
}: {
  error: unknown
  retry: () => void
  home?: string
}) {
  useEffect(() => {
    console.error(error)
  }, [error])
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined
  return (
    <div role="alert" className="mx-auto grid max-w-md place-items-center gap-4 py-20 text-center">
      <span
        className="grid size-12 place-items-center rounded-full bg-danger/10 text-danger"
        aria-hidden
      >
        <TriangleAlert className="size-5" />
      </span>
      <div className="grid gap-1.5">
        <h1 className="text-lg font-semibold">This page didn't load</h1>
        <p className="text-sm text-muted-foreground">{friendlyError(error)}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => retry()}>Try again</Button>
        <Link
          href={home}
          className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
        >
          Go back home
        </Link>
      </div>
      {digest && <p className="text-xs text-muted-foreground">Reference: {digest}</p>}
    </div>
  )
}
