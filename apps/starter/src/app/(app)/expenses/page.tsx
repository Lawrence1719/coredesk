import { can, requirePermission } from "@templates/auth/guards"
import { db } from "@templates/db"
import { hrDepartment } from "@templates/db/schema"
import { EXPENSE_CATEGORIES, formatMoney, listExpenses } from "@templates/expenses"
import { Card, PageHeader } from "@templates/ui/card"
import { asc, eq } from "drizzle-orm"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { ExpenseForm, ExpenseStatusBadge } from "@/components/expenses"
import { currentFeatures } from "@/lib/features"

export const metadata: Metadata = { title: "Expenses" }

export default async function ExpensesPage() {
  const { user, orgId } = await requirePermission({ expense: ["submit"] }).catch(() =>
    redirect("/dashboard"),
  )
  const seeAll = await can({ expense: ["read"] })
  const [rows, departments, features] = await Promise.all([
    listExpenses(orgId, seeAll ? {} : { submittedBy: user.id }),
    db
      .select({ id: hrDepartment.id, name: hrDepartment.name })
      .from(hrDepartment)
      .where(eq(hrDepartment.orgId, orgId))
      .orderBy(asc(hrDepartment.name)),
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
        <Card className="overflow-x-auto p-0">
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No expenses yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">What</th>
                  {seeAll && <th className="px-4 py-2 font-medium">By</th>}
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map(({ expense: e, submittedByName, departmentName }) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                      {e.spentOn}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link href={`/expenses/${e.id}`} className="font-medium hover:underline">
                        {e.description}
                      </Link>
                      <span className="block text-xs text-muted-foreground capitalize">
                        {e.category}
                        {departmentName && ` · ${departmentName}`}
                      </span>
                    </td>
                    {seeAll && <td className="px-4 py-2.5">{submittedByName ?? "Someone"}</td>}
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatMoney(e.amountCents, e.currency)}
                    </td>
                    <td className="px-4 py-2.5">
                      <ExpenseStatusBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
              {byCurrency.size > 0 && (
                <tfoot className="border-t text-sm">
                  {[...byCurrency].map(([cur, cents]) => (
                    <tr key={cur}>
                      <td className="px-4 py-2.5 font-medium" colSpan={seeAll ? 3 : 2}>
                        Approved, {cur}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatMoney(cents, cur)}
                      </td>
                      <td />
                    </tr>
                  ))}
                </tfoot>
              )}
            </table>
          )}
        </Card>
        <Card className="grid content-start gap-4 p-5">
          <div>
            <h2 className="font-semibold">Record an expense</h2>
            <p className="text-sm text-muted-foreground">
              {features.approvals.enabled
                ? "If an approval rule applies, it waits for a sign-off first."
                : "It counts as money out straight away."}
            </p>
          </div>
          <ExpenseForm
            currency={features.business.currency}
            categories={[...EXPENSE_CATEGORIES]}
            departments={departments}
          />
        </Card>
      </div>
    </div>
  )
}
