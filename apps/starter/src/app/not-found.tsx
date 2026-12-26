import { ThemeToggle } from "@templates/shell"
import Image from "next/image"
import Link from "next/link"
import { NotFoundView } from "@/components/not-found-view"

export const metadata = { title: "404 · Page not found" }

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-[#fbfcff] text-[#151c2b] dark:bg-[#0c0f16] dark:text-[#f5f7fc]">
      <header className="flex items-center justify-between px-5 py-5 sm:px-10 sm:py-7">
        <Link href="/" className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
          <Image src="/icon.svg" width={32} height={32} alt="" unoptimized />
          CoreDesk
        </Link>
        <ThemeToggle />
      </header>
      <main className="grid flex-1 place-items-center px-4 pt-6 pb-24">
        <NotFoundView />
      </main>
    </div>
  )
}
