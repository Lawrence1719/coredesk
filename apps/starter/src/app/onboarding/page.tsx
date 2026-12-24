import { auth } from "@templates/auth"
import { requireUser } from "@templates/auth/guards"
import { headers } from "next/headers"

import { ChooseOrganization, CreateOrgForm } from "@/components/org"

export default async function OnboardingPage() {
  const { user, session } = await requireUser()
  // The business menu also links here explicitly to create an additional organization.
  const orgs = session.activeOrganizationId
    ? []
    : await auth.api.listOrganizations({ headers: await headers() })
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <p className="text-sm text-muted-foreground">Welcome, {user.name}</p>
        {orgs.length ? (
          <>
            <h1 className="mt-1 text-xl font-semibold">Choose an organization</h1>
            <ChooseOrganization orgs={orgs.map(({ id, name }) => ({ id, name }))} />
            <details className="mt-6">
              <summary className="cursor-pointer text-sm font-medium">
                Create another organization
              </summary>
              <CreateOrgForm />
            </details>
          </>
        ) : (
          <>
            <h1 className="mt-1 text-xl font-semibold">Create your organization</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Next, choose the modules your business needs. You can change them later.
            </p>
            <CreateOrgForm />
          </>
        )}
      </div>
    </main>
  )
}
