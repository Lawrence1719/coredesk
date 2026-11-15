import { countPermissions, PRESET_ROLES, TOTAL_PERMISSIONS } from "@templates/auth/catalog"
import { can, requirePermission } from "@templates/auth/guards"
import { listRoles } from "@templates/auth/roles"
import { Card, PageHeader } from "@templates/ui/card"
import { Check } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { AddPresetRoles } from "@/components/roles"
import { permissionGroups } from "@/lib/roles"

export const metadata: Metadata = { title: "Roles" }

export default async function RolesPage() {
  const { orgId } = await requirePermission({ ac: ["read"] }).catch(() =>
    redirect("/settings/organization"),
  )
  const [roles, groups, canCreate] = await Promise.all([
    listRoles(orgId),
    permissionGroups(),
    can({ ac: ["create"] }),
  ])
  const missing = PRESET_ROLES.filter((p) => !roles.some((r) => r.name === p.name)).map(
    (p) => p.label,
  )
  const has = (role: (typeof roles)[number], resource: string, action: string) =>
    ((role.permission as Record<string, string[] | undefined>)[resource] ?? []).includes(action)

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Roles"
        description="Each person gets a role, and the role decides what they can see and do. Edit the ready-made ones or make your own."
        actions={
          canCreate && (
            <div className="flex flex-wrap gap-2">
              {missing.length > 0 && <AddPresetRoles missing={missing} />}
              <Link
                href="/settings/roles/new"
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                New role
              </Link>
            </div>
          )
        }
      />

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {roles.map((r) => (
          <li key={r.name}>
            <Link
              href={`/settings/roles/${encodeURIComponent(r.name)}`}
              className="grid h-full gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40"
            >
              <span className="flex items-center gap-2">
                <span className="font-semibold">{r.label}</span>
                {r.builtIn && (
                  <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                    Built-in
                  </span>
                )}
              </span>
              <span className="text-sm text-muted-foreground">
                {r.description || "No description yet."}
              </span>
              <span className="mt-auto flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>
                  {r.members} {r.members === 1 ? "person" : "people"}
                </span>
                <span>
                  {countPermissions(r.permission)} of {TOTAL_PERMISSIONS} permissions
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <Card className="p-0">
        <div className="border-b p-4">
          <h2 className="font-semibold">Compare roles</h2>
          <p className="text-sm text-muted-foreground">Who can do what, side by side.</p>
        </div>
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b">
                <th scope="col" className="sticky left-0 bg-card p-2 text-left font-medium">
                  <span className="sr-only">Permission</span>
                </th>
                {roles.map((r) => (
                  <th
                    key={r.name}
                    scope="col"
                    className="p-2 text-center text-xs font-medium whitespace-nowrap"
                  >
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key} className={g.off ? "opacity-60" : undefined}>
                <tr className="bg-muted/50">
                  <th
                    scope="colgroup"
                    colSpan={roles.length + 1}
                    className="sticky left-0 p-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                  >
                    {g.title}
                    {g.off && " · switched off"}
                  </th>
                </tr>
                {g.items.map((i) => (
                  <tr key={`${i.resource}:${i.action}`} className="border-b last:border-0">
                    <th scope="row" className="sticky left-0 bg-card p-2 text-left font-normal">
                      {i.label}
                    </th>
                    {roles.map((r) => (
                      <td key={r.name} className="p-2 text-center">
                        {has(r, i.resource, i.action) ? (
                          <Check
                            className="mx-auto size-4 text-success"
                            aria-label={`${r.label} can`}
                          />
                        ) : (
                          <span
                            className="text-muted-foreground/50"
                            aria-label={`${r.label} can't`}
                          >
                            ·
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </Card>
    </div>
  )
}
