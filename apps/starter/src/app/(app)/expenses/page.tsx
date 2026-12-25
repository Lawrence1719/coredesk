import { can, requirePermission } from "@templates/auth/guards"
import {
  EXPENSE_STATUSES,
  type ExpenseStatus,
  formatMoney,
  listExpenses,
  STATUS_LABELS,
} from "@templates/expenses"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ExpenseForm, ExpenseStatusBadge } from "@/components/expenses"
import { RecordTable } from "@/components/record-table"
import { expenseForm } from "@/lib/creation-forms"
import { currentFeatures } from "@/lib/features"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Expenses" }

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const sp = await searchParams
  const table = tableParams(sp)
  const { user, orgId } = await requirePermission({ expense: ["submit"] }).catch(() =>
    redirect("/dashboard"),
  )
  const seeAll = await can({ expense: ["read"] })
  const [rows, form, features] = await Promise.all([
    listExpenses(orgId, {
      table,
      status: EXPENSE_STATUSES.includes(sp.status as ExpenseStatus)
        ? (sp.status as ExpenseStatus)
        : undefined,
      submittedBy: seeAll ? undefined : user.id,
    }),
    expenseForm({ orgId }),
    currentFeatures(),
  ])
  const posted = rows.filter((r) => r.expense.status === "approved")
  const byCurrency = new Map<string, number>()
  for (const r of posted)
    byCurrency.set(
      r.expense.currency,
      (byCurrency.get(r.expense.currency) ?? 0) + r.expense.amountCents,
    )

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Expenses"
        description={
          seeAll
            ? "Money spent outside purchasing. Approved expenses count as money out."
            : "What you've spent for the business."
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-2">
          <RecordTable
            filters={[
              {
                key: "status",
                label: "All statuses",
                options: EXPENSE_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
              },
            ]}
            scope={orgId}
            label="Expenses"
            {...pageInfo(table, rows)}
            search="Search expenses…"
            empty="No expenses yet."
            columns={[
              { key: "date", label: "Date", sortable: true },
              { key: "what", label: "What", sortable: true },
              ...(seeAll ? [{ key: "by", label: "By", sortable: true, secondary: true }] : []),
              { key: "amount", label: "Amount", sortable: true, numeric: true },
              { key: "status", label: "Status", sortable: true, secondary: true },
            ]}
            rows={rows.map(({ expense: e, submittedByName, departmentName }) => {
              return {
                id: e.id,
                label: e.description,
                links: [{ label: "Open record", href: `/expenses/${e.id}` }],
                cells: {
                  date: <div className="whitespace-nowrap text-muted-foreground">{e.spentOn}</div>,
                  what: (
                    <>
                      <Link href={`/expenses/${e.id}`} className="font-medium hover:underline">
                        {e.description}{" "}
                        {e.businessRef && (
                          <span className="block font-mono text-xs font-normal text-muted-foreground">
                            {e.businessRef}
                          </span>
                        )}
                      </Link>
                      <span className="block text-xs text-muted-foreground capitalize">
                        {e.category}
                        {departmentName && ` · ${departmentName}`}
                      </span>
                    </>
                  ),
                  by: seeAll ? (submittedByName ?? "Someone") : null,
                  amount: (
                    <div className="text-right tabular-nums">
                      {formatMoney(e.amountCents, e.currency)}
                    </div>
                  ),
                  status: <ExpenseStatusBadge status={e.status} />,
                },
              }
            })}
          />
          {[...byCurrency].map(([cur, cents]) => (
            <p key={cur} className="text-right text-sm font-medium tabular-nums">
              Approved on this page · {formatMoney(cents, cur)}
            </p>
          ))}
        </div>
        <Card className="grid content-start gap-4 p-5">
          <div>
            <h2 className="font-semibold">Record an expense</h2>
            <p className="text-sm text-muted-foreground">
              {features.approvals.enabled
                ? "If an approval rule applies, it waits for a sign-off first."
                : "It counts as money out straight away."}
            </p>
          </div>
          <ExpenseForm {...form} />
        </Card>
      </div>
    </div>
  )
}
