import { approvalFor } from "@templates/approvals"
import { can, requirePermission } from "@templates/auth/guards"
import { formatMoney, getExpense, PAID_VIA_LABELS } from "@templates/expenses"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ApprovalTrail } from "@/components/approvals"
import { ExpenseStatusBadge, WithdrawExpense } from "@/components/expenses"
import { RecordDetail } from "@/components/record-detail"
import { RecordReference } from "@/components/record-reference"
import { expenseFlow } from "@/lib/record-workflows"

export const metadata: Metadata = { title: "Expense" }

export default async function ExpensePage({ params }: PageProps<"/expenses/[id]">) {
  const { id } = await params
  const { user, orgId } = await requirePermission({ expense: ["submit"] }).catch(() =>
    redirect("/dashboard"),
  )
  const row = await getExpense(orgId, id)
  if (!row) notFound()
  const e = row.expense
  const [seeAll, canManage] = await Promise.all([
    can({ expense: ["read"] }),
    can({ expense: ["manage"] }),
  ])
  if (e.submittedBy !== user.id && !seeAll) notFound()
  const approval = await approvalFor(orgId, "expense", e.id)

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <Link href="/expenses" className="text-sm text-muted-foreground hover:underline">
        ← Expenses
      </Link>
      <PageHeader
        title={e.description}
        description={`Expense · ${e.spentOn}`}
        actions={
          e.status === "submitted" && (e.submittedBy === user.id || canManage) ? (
            <WithdrawExpense id={e.id} />
          ) : null
        }
      />
      <RecordReference code={e.businessRef} />
      <RecordDetail
        workflow={expenseFlow(e.status, approval?.status === "approved")}
        type="expense"
        id={id}
        events={[
          { at: e.createdAt, label: "Expense submitted" },
          { at: e.postedAt, label: "Posted" },
        ]}
      >
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {formatMoney(e.amountCents, e.currency)}
            </p>
            <ExpenseStatusBadge status={e.status} />
          </div>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">Spent on</dt>
            <dd>{e.spentOn}</dd>
            <dt className="text-muted-foreground">Category</dt>
            <dd className="capitalize">{e.category}</dd>
            <dt className="text-muted-foreground">Paid by</dt>
            <dd>{PAID_VIA_LABELS[e.paidVia]}</dd>
            {row.departmentName && (
              <>
                <dt className="text-muted-foreground">Department</dt>
                <dd>{row.departmentName}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Submitted by</dt>
            <dd>{row.submittedByName ?? "Someone"}</dd>
            {e.postedAt && (
              <>
                <dt className="text-muted-foreground">Money out</dt>
                <dd>Recorded in the ledger</dd>
              </>
            )}
          </dl>
        </Card>
        <Card className="grid gap-3 p-5">
          <h2 className="font-semibold">Approval</h2>
          {approval ? (
            <ApprovalTrail approval={approval} />
          ) : (
            <p className="text-sm text-muted-foreground">
              No approval was needed: no rule applied when it was submitted.
            </p>
          )}
        </Card>
      </RecordDetail>
    </div>
  )
}
