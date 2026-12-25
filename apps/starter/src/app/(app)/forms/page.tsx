import { requirePermission } from "@templates/auth/guards"
import { listForms } from "@templates/forms"
import { Card, PageHeader } from "@templates/ui/card"
import { SubmitButton } from "@templates/ui/form"
import { EmptyState } from "@templates/ui/states"
import { Plus } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { newFormAction } from "@/app/actions/forms"
import { BusinessStatus } from "@/components/business-status"
import { timeAgo } from "@/components/time-ago"

export const metadata: Metadata = { title: "Forms" }

export default async function FormsPage() {
  const ctx = await requirePermission({ form: ["manage"] }).catch(() => redirect("/dashboard"))
  const forms = await listForms(ctx)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Forms"
        description="Intake forms, surveys and requests. Share a link and collect responses."
        actions={
          <form action={newFormAction}>
            <SubmitButton pendingLabel="Creating…">
              <Plus /> New form
            </SubmitButton>
          </form>
        }
      />
      <Card className="p-0">
        {forms.length === 0 ? (
          <EmptyState
            title="No forms yet."
            description="Create a form to start collecting responses."
          />
        ) : (
          <ul className="divide-y">
            {forms.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <Link href={`/forms/${f.id}`} className="font-medium hover:underline">
                    {f.title}{" "}
                    {f.businessRef && (
                      <span className="block font-mono text-xs font-normal text-muted-foreground">
                        {f.businessRef}
                      </span>
                    )}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {f.visibility === "public" ? "Anyone with the link" : "Members only"} · edited{" "}
                    {timeAgo(f.updatedAt)}
                  </p>
                </div>
                <BusinessStatus status={f.status} />
                <Link
                  href={`/forms/${f.id}/responses`}
                  className="text-sm text-muted-foreground hover:text-foreground"
                >
                  {f.responses} {f.responses === 1 ? "response" : "responses"}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
