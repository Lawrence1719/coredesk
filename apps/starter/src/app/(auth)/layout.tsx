import { getSession } from "@templates/auth/guards"
import { redirect } from "next/navigation"

import { EntryShell } from "./entry-shell"

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getSession()) redirect("/dashboard")
  return <EntryShell>{children}</EntryShell>
}
