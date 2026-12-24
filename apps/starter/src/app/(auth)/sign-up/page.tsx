import { demoOrgId } from "@templates/auth"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { AuthForm } from "@/components/auth-form"

export const metadata = { title: "Create an account" }

export default function Page() {
  if (demoOrgId) redirect("/sign-in")
  return (
    <Suspense>
      <AuthForm mode="sign-up" />
    </Suspense>
  )
}
