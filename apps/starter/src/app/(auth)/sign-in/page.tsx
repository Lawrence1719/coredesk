import { demoEmail, demoOrgId } from "@templates/auth"
import { Suspense } from "react"

import { AuthForm } from "@/components/auth-form"

export const metadata = { title: "Sign in" }

export default function Page() {
  return (
    <Suspense>
      <AuthForm mode="sign-in" visitorEmail={demoOrgId ? demoEmail : undefined} />
    </Suspense>
  )
}
