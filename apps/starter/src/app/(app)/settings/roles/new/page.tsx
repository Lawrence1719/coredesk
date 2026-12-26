import { PRESET_ROLES } from "@coredesk/auth/catalog"
import { requirePermission } from "@coredesk/auth/guards"
import { myPermissions } from "@coredesk/auth/roles"
import { Card, PageHeader } from "@coredesk/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { RoleEditor } from "@/components/roles"
import { permissionGroups } from "@/lib/roles"

export const metadata: Metadata = { title: "New role" }

export default async function NewRolePage() {
  const { orgId, user } = await requirePermission({ ac: ["create"] }).catch(() =>
    redirect("/settings/roles"),
  )
  const [groups, mine] = await Promise.all([permissionGroups(), myPermissions(orgId, user.id)])
  return (
    <div className="grid gap-6">
      <PageHeader
        title="New role"
        description="Name the job, then tick what people in it can do. You can only give access you have yourself."
      />
      <Card className="p-5">
        <RoleEditor
          mode="create"
          initial={{ name: "", label: "", description: "", permission: {} }}
          groups={groups}
          presets={PRESET_ROLES}
          grantable={mine.isOwner ? null : mine.permission}
        />
      </Card>
    </div>
  )
}
