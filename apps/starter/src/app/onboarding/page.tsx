import { auth, demoEmail } from "@templates/auth"
import { requireUser } from "@templates/auth/guards"
import { ArrowLeft, Plus } from "lucide-react"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import styles from "@/app/(auth)/auth.module.css"
import { EntryShell } from "@/app/(auth)/entry-shell"
import { ChooseOrganization, CreateOrgForm } from "./organization-forms"

export const metadata = { title: "Organization setup" }

export default async function OnboardingPage() {
  const { user, session } = await requireUser()
  if (user.email === demoEmail) redirect("/dashboard")
  // The business menu also links here explicitly to create an additional organization.
  const orgs = session.activeOrganizationId
    ? []
    : await auth.api.listOrganizations({ headers: await headers() })

  return (
    <EntryShell>
      <section className={styles.panel} aria-labelledby="organization-heading">
        {orgs.length ? (
          <>
            <h1 id="organization-heading">Choose an organization</h1>
            <p className={styles.description}>
              Welcome back, {user.name}. Which workspace would you like to open?
            </p>
            <ChooseOrganization orgs={orgs.map(({ id, name, logo }) => ({ id, name, logo }))} />
            <details className="group mt-6 border-t pt-4">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--link)]">
                <Plus aria-hidden size={18} className="group-open:rotate-45" />
                Create another organization
              </summary>
              <CreateOrgForm />
            </details>
          </>
        ) : (
          <>
            <ol className={styles.steps} aria-label="Workspace setup">
              <li aria-current="step">
                <span>1</span>Organization
              </li>
              <li>
                <span>2</span>Modules
              </li>
            </ol>
            <h1 id="organization-heading">Name your organization</h1>
            <p className={styles.description}>
              Welcome, {user.name}. Enter the business or team name you want to use in CoreDesk.
            </p>
            <CreateOrgForm />
            <p className="mt-5 text-center text-sm text-muted-foreground">
              You can change modules later in Settings.
            </p>
            {session.activeOrganizationId && (
              <p className={styles.switchMode}>
                <Link href="/dashboard" className="inline-flex items-center gap-2">
                  <ArrowLeft aria-hidden size={16} /> Back to dashboard
                </Link>
              </p>
            )}
          </>
        )}
      </section>
    </EntryShell>
  )
}
