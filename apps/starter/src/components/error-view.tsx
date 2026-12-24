"use client"

import { friendlyError } from "@templates/ui/errors"
import { ErrorState } from "@templates/ui/states"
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
    <ErrorState
      title={<h1 className="text-lg">This page didn’t load</h1>}
      description={
        <>
          {friendlyError(error)}
          {digest && <p className="mt-2 text-xs">Reference: {digest}</p>}
        </>
      }
      className="py-20"
      onRetry={retry}
      actions={
        <Link
          href={home}
          className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
        >
          Go back home
        </Link>
      }
    />
  )
}
