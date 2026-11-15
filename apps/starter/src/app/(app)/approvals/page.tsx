import { inbox, listRequests } from "@templates/approvals"
import { can, requireOrg } from "@templates/auth/guards"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"

import { ApprovalItem, RequestTable } from "@/components/approvals"

export const metadata: Metadata = { title: "Approvals" }

export default async function ApprovalsPage() {
  const { user, orgId } = await requireOrg()
  const ctx = { orgId, user: { id: user.id } }
  const [waiting, mine, canSeeAll, canManage] = await Promise.all([
    inbox(ctx),
    listRequests(orgId, { requesterId: user.id, limit: 20 }),
    can({ approval: ["read"] }),
    can({ approval: ["manage"] }),
  ])
  const all = canSeeAll ? await listRequests(orgId, { limit: 50 }) : []

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Approvals"
        description="Purchases, bills and expenses waiting for a decision."
        actions={
          canManage ? (
            <Link
              href="/settings/approvals"
              className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-accent"
            >
              Approval rules
            </Link>
          ) : null
        }
      />

      <section className="grid gap-3">
        <h2 className="text-sm font-semibold">
          Waiting on you{waiting.length > 0 && ` (${waiting.length})`}
        </h2>
        {waiting.length === 0 ? (
          <Card className="text-sm text-muted-foreground">Nothing needs your approval.</Card>
        ) : (
          <div className="grid gap-3">
            {waiting.map((r) => (
              <ApprovalItem
                key={r.id}
                request={{
                  id: r.id,
                  title: r.title,
                  link: r.link,
                  docType: r.docType,
                  amountCents: r.amountCents,
                  currency: r.currency,
                  category: r.category,
                  requesterName: r.requesterName,
                  step: r.currentStep,
                  steps: r.steps.length,
                  createdAt: r.createdAt.toISOString(),
                }}
              />
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-3">
        <h2 className="text-sm font-semibold">Your requests</h2>
        <RequestTable rows={mine} empty="You haven't asked for anything yet." />
      </section>

      {canSeeAll && (
        <section className="grid gap-3">
          <h2 className="text-sm font-semibold">Everyone&apos;s requests</h2>
          <RequestTable rows={all} empty="No requests yet." showRequester />
        </section>
      )}
    </div>
  )
}
