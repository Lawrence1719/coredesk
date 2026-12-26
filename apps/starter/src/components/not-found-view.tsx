import { ArrowLeft } from "lucide-react"
import Image from "next/image"
import Link from "next/link"

export function NotFoundView({ workspace = false }: { workspace?: boolean }) {
  return (
    <div className="flex flex-col items-center text-center">
      <Image
        src="/not-found.svg"
        alt=""
        width={640}
        height={264}
        unoptimized
        className="w-full max-w-[34rem]"
      />
      <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
        <span className="sr-only">404: </span>Page not found
      </h1>
      <p className="mt-3 max-w-sm text-balance text-sm leading-relaxed text-muted-foreground sm:text-base">
        {workspace
          ? "This page may have moved or may not be available in your current organization."
          : "The address may be incorrect, or the page may have moved."}
      </p>
      <Link
        href={workspace ? "/dashboard" : "/"}
        className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#255bdc] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1b49bd] focus-visible:outline-offset-4 dark:bg-[#3064e9] dark:hover:bg-[#255bdc]"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {workspace ? "Back to dashboard" : "Back to CoreDesk"}
      </Link>
    </div>
  )
}
