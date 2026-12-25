import { auth, demoEmail } from "@templates/auth"
import { roleLabel } from "@templates/auth/catalog"
import { can, requireOrg } from "@templates/auth/guards"
import { grantableRoles } from "@templates/auth/roles"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CancelInvite, InviteForm, MemberActions } from "@/components/org"
import { OrganizationForm } from "@/components/settings"

export const metadata: Metadata = { title: "Organization" }

export default async function OrganizationSettingsPage() {
  const { user, orgId } = await requireOrg()
  if (user.email === demoEmail) redirect("/dashboard")
  const [org, canManage, canEdit, grantable, canInvite] = await Promise.all([
    auth.api.getFullOrganization({ headers: await headers(), query: { organizationId: orgId } }),
    can({ member: ["update"] }),
    can({ organization: ["update"] }),
    grantableRoles(orgId, user.id),
    can({ invitation: ["create"] }),
  ])
  const roleOptions = grantable.map((r) => ({ name: r.name, label: r.label }))
  if (!org) return null
  const pending = org.invitations.filter((i) => i.status === "pending")

  return (
    <div className="grid gap-6">
      <PageHeader title="Organization" description="Name, picture, members and invitations." />

      <Card className="max-w-xl">
        <OrganizationForm
          key={org.id}
          id={org.id}
          name={org.name}
          logo={org.logo}
          disabled={!canEdit}
        />
      </Card>

      <Card>
        <h2 className="font-semibold">Members ({org.members.length})</h2>
        <ul className="mt-4 divide-y">
          {org.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="text-sm font-medium">
                  {m.user.name} {m.userId === user.id && "(you)"}
                </p>
                <p className="text-sm text-muted-foreground">{m.user.email}</p>
              </div>
              <MemberActions
                memberId={m.id}
                name={m.user.name}
                role={m.role}
                roleLabel={m.role
                  .split(",")
                  .map((r) => roleLabel(r.trim()))
                  .join(", ")}
                roles={roleOptions}
                canManage={canManage && m.userId !== user.id}
              />
            </li>
          ))}
        </ul>
      </Card>

      {canInvite && (
        <Card className="grid gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Invite people</h2>
            <Link
              href="/settings/roles"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              What can each role do?
            </Link>
          </div>
          <InviteForm roles={roleOptions} />
          {pending.length > 0 && (
            <ul className="divide-y">
              {pending.map((i) => (
                <li key={i.id} className="flex items-center justify-between py-2 text-sm">
                  <span>
                    {i.email} · {roleLabel(i.role ?? "member")}
                  </span>
                  <CancelInvite id={i.id} email={i.email} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  )
}
