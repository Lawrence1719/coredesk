import { listRequests } from "@templates/approvals"
import { can } from "@templates/auth/guards"
import { PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { ApprovalItem, RequestTable } from "@/components/approvals"
import { approvalQueues } from "@/lib/approval-queues"
import { deskAccess } from "@/lib/desk-access"

export const metadata: Metadata = { title: "Approvals" }

export default async function ApprovalsPage() {
  const desk = await deskAccess()
  const { user, orgId } = desk
  const [{ review: waiting, execution, ready }, history, canSeeAll, canManage] = await Promise.all([
    approvalQueues(desk),
    listRequests(orgId, { requesterId: user.id, limit: 20 }),
    can({ approval: ["read"] }),
    can({ approval: ["manage"] }),
  ])
  // Current completions must be reachable even if older than the history window.
  const current = new Set(ready.map((r) => r.id))
  const mine = [
    ...ready.map((r) => ({ ...r, canExecute: true })),
    ...history.filter((r) => !current.has(r.id)).map((r) => ({ ...r, canExecute: false })),
  ]
  const all = canSeeAll ? await listRequests(orgId, { limit: 50 }) : []

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Approvals"
        description="Review requests and complete approved transactions within your assignment."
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

      <section id="review" className="grid scroll-mt-20 gap-3">
        <h2 className="text-sm font-semibold">
          Waiting on you{waiting.length > 0 && ` (${waiting.length})`}
        </h2>
        {waiting.length === 0 ? (
          <EmptyState compact className="rounded-xl border" title="Nothing needs your approval." />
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
                  details: Array.isArray(r.retailPayload?.lines)
                    ? r.retailPayload.lines
                        .map((l) => String(l.quantity / 1000) + " × " + l.description)
                        .join(", ")
                    : undefined,
                  step: r.currentStep,
                  steps: r.steps.length,
                  createdAt: r.createdAt.toISOString(),
                }}
              />
            ))}
          </div>
        )}
      </section>

      {execution.length > 0 && (
        <section id="complete" className="grid scroll-mt-20 gap-3">
          <h2 className="text-sm font-semibold">Ready for you to complete</h2>
          <RequestTable rows={execution} empty="" showRequester execution />
        </section>
      )}
      <section id="mine" className="grid scroll-mt-20 gap-3">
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
