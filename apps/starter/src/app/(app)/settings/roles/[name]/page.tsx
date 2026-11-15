import { covers } from "@templates/auth/catalog"
import { can, requirePermission } from "@templates/auth/guards"
import { getRole, myPermissions } from "@templates/auth/roles"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { PermissionList, RoleEditor } from "@/components/roles"
import { permissionGroups } from "@/lib/roles"

export const metadata: Metadata = { title: "Role" }

export default async function RolePage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  const { orgId, user } = await requirePermission({ ac: ["read"] }).catch(() =>
    redirect("/settings/organization"),
  )
  const [role, groups, canUpdate, mine] = await Promise.all([
    getRole(orgId, decodeURIComponent(name)),
    permissionGroups(),
    can({ ac: ["update"] }),
    myPermissions(orgId, user.id),
  ])
  if (!role) notFound()
  const editable =
    !role.builtIn && canUpdate && (mine.isOwner || covers(mine.permission, role.permission))
  const people = `${role.members} ${role.members === 1 ? "person has" : "people have"} this role.`

  return (
    <div className="grid gap-6">
      <Link href="/settings/roles" className="text-sm text-muted-foreground hover:text-foreground">
        ← Roles
      </Link>
      {editable ? (
        <>
          <PageHeader title={`Edit ${role.label}`} description={people} />
          <Card className="p-5">
            <RoleEditor
              mode="edit"
              initial={role}
              groups={groups}
              grantable={mine.isOwner ? null : mine.permission}
              members={role.members}
            />
          </Card>
        </>
      ) : (
        <>
          <PageHeader title={role.label} description={`${role.description} ${people}`.trim()} />
          {role.builtIn ? (
            <p className="text-sm text-muted-foreground">
              Built-in roles are set in code and can't be edited.
            </p>
          ) : (
            canUpdate && (
              <p className="text-sm text-muted-foreground">
                This role has access you don't have, so only someone with that access can change it.
              </p>
            )
          )}
          <PermissionList groups={groups} permission={role.permission} />
        </>
      )}
    </div>
  )
}
