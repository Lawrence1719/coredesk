"use client"

import { CancelButton } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { useContext } from "react"
import { CreationHost } from "./quick-create-context"

/** Quick create stays on the current screen. Standalone forms have a safe target even on a direct visit. */
export function EditorCancel({ href, disabled }: { href: string; disabled?: boolean }) {
  const host = useContext(CreationHost)
  const router = useRouter()
  return (
    <CancelButton disabled={disabled} onClick={() => (host ? host.close() : router.push(href))} />
  )
}
