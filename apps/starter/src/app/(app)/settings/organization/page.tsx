import { auth, demoEmail } from "@templates/auth"
import { roleLabel } from "@templates/auth/catalog"
import { can, requireOrg } from "@templates/auth/guards"
import { grantableRoles } from "@templates/auth/roles"
import { OrganizationPicture } from "@templates/shell"
import { Card, PageHeader } from "@templates/ui/card"
import { ArrowUpRight } from "lucide-react"
import type { Metadata } from "next"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CancelInvite, InviteDialog, MemberActions } from "@/components/org"
import { OrganizationEditor } from "@/components/settings"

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
    <div className="@container grid min-w-0 gap-6">
      <PageHeader
        title="Organization"
        description="Your organization’s profile and team access."
        actions={
          canInvite && (
            <Link
              href="/settings/roles"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              View roles <ArrowUpRight aria-hidden className="size-4" />
            </Link>
          )
        }
      />

      <div className="grid min-w-0 items-start gap-6 @[51rem]:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="grid min-w-0 gap-4 p-5 @[24rem]:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Profile</h2>
            {canEdit && (
              <OrganizationEditor key={org.id} id={org.id} name={org.name} logo={org.logo} />
            )}
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <OrganizationPicture
              name={org.name}
              logo={org.logo}
              className="size-10 rounded-lg text-lg"
            />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Organization name</p>
              <p className="mt-0.5 font-medium [overflow-wrap:anywhere]">{org.name}</p>
            </div>
          </div>
        </Card>

        <Card className="min-w-0 divide-y p-0">
          <section className="p-5 @[24rem]:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Members ({org.members.length})</h2>
              {canInvite && <InviteDialog key={org.id} roles={roleOptions} />}
            </div>
            <ul className="@container mt-4 divide-y">
              {org.members.map((m) => (
                <li
                  key={m.id}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-3 text-sm [overflow-wrap:anywhere] first:pt-0 last:pb-0"
                >
                  <span
                    aria-hidden
                    className="row-span-2 grid size-9 place-items-center rounded-full bg-accent text-xs font-semibold"
                  >
                    {Array.from(m.user.name.trim() || m.user.email)[0]?.toUpperCase()}
                  </span>
                  <p className="font-medium">
                    {m.user.name}{" "}
                    {m.userId === user.id && (
                      <span className="font-normal text-muted-foreground">(you)</span>
                    )}
                  </p>
                  <p className="col-start-2 col-end-4 text-muted-foreground @[25rem]:col-end-3">
                    {m.user.email}
                  </p>
                  <div className="col-start-3 row-start-1 max-w-28 @[25rem]:row-span-2 @[25rem]:row-start-1 @[25rem]:max-w-48">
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
                  </div>
                </li>
              ))}
            </ul>
          </section>
          {canInvite && pending.length > 0 && (
            <section className="p-5 @[24rem]:p-6">
              <h2 className="font-semibold">Pending invitations ({pending.length})</h2>
              <ul className="mt-4 divide-y">
                {pending.map((i) => (
                  <li
                    key={i.id}
                    className="flex items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <p>{i.email}</p>
                      <p className="text-muted-foreground">{roleLabel(i.role ?? "member")}</p>
                    </div>
                    <CancelInvite id={i.id} email={i.email} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </Card>
      </div>
    </div>
  )
}
