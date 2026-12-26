"use client"

import { signOut } from "@coredesk/auth/client"
import { confirm } from "@coredesk/ui/confirm"
import { useRouter } from "next/navigation"

/** The account menu and command palette must make the same decision. */
export function useSignOut() {
  const router = useRouter()
  return async () => {
    if (
      !(await confirm({
        title: "Sign out?",
        description: "Unsaved changes may be lost.",
        confirmLabel: "Sign out",
        cancelLabel: "Stay signed in",
      }))
    )
      return
    await signOut()
    router.replace("/sign-in")
    router.refresh()
  }
}
