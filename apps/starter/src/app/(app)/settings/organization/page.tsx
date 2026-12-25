import { auth, demoEmail } from "@templates/auth"
import { roleLabel } from "@templates/auth/catalog"
import { can, requireOrg } from "@templates/auth/guards"
import { grantableRoles } from "@templates/auth/roles"
import { Card, PageHeader } from "@templates/ui/card"
import { ArrowUpRight } from "lucide-react"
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
    <div className="@container grid min-w-0 gap-6">
      <PageHeader
        title="Organization"
        description="Manage your organization’s profile and team access."
      />

      <div className="grid min-w-0 items-start gap-6 @[51rem]:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="grid min-w-0 gap-4 p-5 @[24rem]:p-6">
          <h2 className="font-semibold">Profile</h2>
          <OrganizationForm
            key={org.id}
            id={org.id}
            name={org.name}
            logo={org.logo}
            disabled={!canEdit}
          />
        </Card>

        <Card className="@container min-w-0 divide-y p-0">
          {canInvite && (
            <section className="grid min-w-0 gap-4 p-5 @[24rem]:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Invite people</h2>
                <Link
                  href="/settings/roles"
                  className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  View roles <ArrowUpRight aria-hidden className="size-4" />
                </Link>
              </div>
              <InviteForm roles={roleOptions} />
            </section>
          )}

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

          <section className="p-5 @[24rem]:p-6">
            <h2 className="font-semibold">Members ({org.members.length})</h2>
            <ul className="mt-4 divide-y">
              {org.members.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 flex-[1_1_11rem] items-center gap-3">
                    <span
                      aria-hidden
                      className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold"
                    >
                      {Array.from(m.user.name.trim() || m.user.email)[0]?.toUpperCase()}
                    </span>
                    <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                      <p className="font-medium">
                        {m.user.name}{" "}
                        {m.userId === user.id && (
                          <span className="font-normal text-muted-foreground">(you)</span>
                        )}
                      </p>
                      <p className="text-muted-foreground">{m.user.email}</p>
                    </div>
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
          </section>
        </Card>
      </div>
    </div>
  )
}
