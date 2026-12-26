import { demoEmail } from "@coredesk/auth"
import { requireUser } from "@coredesk/auth/guards"
import { Card, PageHeader } from "@coredesk/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { ProfileForm } from "@/components/settings"

export const metadata: Metadata = { title: "Profile" }

export default async function ProfilePage() {
  const { user } = await requireUser()
  if (user.email === demoEmail) redirect("/dashboard")
  return (
    <div className="grid gap-8">
      <PageHeader title="Profile" description="Your personal account details." />
      <Card className="max-w-xl">
        <ProfileForm name={user.name} email={user.email} />
      </Card>
    </div>
  )
}
