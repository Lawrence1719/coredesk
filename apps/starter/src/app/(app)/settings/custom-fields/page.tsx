import { requirePermission } from "@templates/auth/guards"
import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import Link from "next/link"
import { notFound } from "next/navigation"
import { FieldManager } from "@/components/field-manager"
import { fieldLabels, fieldModules, fieldTargets } from "@/lib/custom-fields"
import { fieldSet } from "@/lib/custom-record"
import { currentFeatures } from "@/lib/features"

export const metadata = { title: "Custom fields" }
export default async function CustomFieldSettings({
  searchParams,
}: PageProps<"/settings/custom-fields">) {
  const { orgId } = await requirePermission({ organization: ["update"] }).catch(() => notFound())
  const { modules } = await currentFeatures()
  const targets = fieldTargets.filter((t) => modules[fieldModules[t]])
  const selected = (await searchParams).record
  const target = selected === undefined ? targets[0] : targets.find((t) => t === selected)
  if (!target) notFound()
  const { fields, schemaVersion } = await fieldSet(orgId, target)
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-3xl gap-6">
      <PageHeader
        title="Custom fields"
        description="Collect extra information on your records. Anyone who can view the record can see these values."
      />
      <nav className="flex flex-wrap gap-x-5 border-b text-sm" aria-label="Record type">
        {targets.map((t) => (
          <Link
            key={t}
            href={"/settings/custom-fields?record=" + t}
            aria-current={target === t ? "page" : undefined}
            className={cn(
              "border-b-2 py-2.5 font-medium",
              target === t
                ? "border-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {fieldLabels[t]}
          </Link>
        ))}
      </nav>
      <FieldManager
        key={orgId + target + schemaVersion}
        orgId={orgId}
        target={target}
        revision={schemaVersion}
        fields={fields}
      />
    </div>
  )
}
