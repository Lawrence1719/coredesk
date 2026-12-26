import { NotFoundView } from "@/components/not-found-view"

export const metadata = { title: "404 · Page not found" }

export default function WorkspaceNotFound() {
  return (
    <div className="grid min-h-[calc(100dvh-7.5rem)] place-items-center pb-14">
      <NotFoundView workspace />
    </div>
  )
}
