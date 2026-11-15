import { can, requirePermission } from "@templates/auth/guards"
import { listSuppliers } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

export const metadata: Metadata = { title: "Suppliers" }

export default async function SuppliersPage({ searchParams }: PageProps<"/purchasing/suppliers">) {
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const q = (await searchParams).q
  const [rows, canOrder] = await Promise.all([
    listSuppliers(orgId, { q: typeof q === "string" ? q : undefined }),
    can({ purchase: ["order"] }),
  ])
  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Who you buy from. A company you also sell to stays one contact: mark it as a supplier on its customer page."
        actions={
          canOrder ? (
            <Link
              href="/purchasing/suppliers/new"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              Add supplier
            </Link>
          ) : null
        }
      />
      <form className="max-w-sm">
        <input
          name="q"
          defaultValue={typeof q === "string" ? q : ""}
          placeholder="Search suppliers"
          aria-label="Search suppliers"
          className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
        />
      </form>
      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No suppliers yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Supplier</th>
                <th className="px-4 py-2 font-medium">Terms</th>
                <th className="px-4 py-2 font-medium">Delivers in</th>
                <th className="px-4 py-2 text-right font-medium">Open orders</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/purchasing/suppliers/${s.id}`}
                      className="font-medium hover:underline"
                    >
                      {s.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {s.isCustomer ? "Also a customer" : (s.email ?? s.supplierCurrency)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">{s.paymentTermsDays} days</td>
                  <td className="px-4 py-2.5">{s.leadTimeDays} days</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{s.openOrders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
