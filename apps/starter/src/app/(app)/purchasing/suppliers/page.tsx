import { can, requirePermission } from "@templates/auth/guards"
import { listSuppliers } from "@templates/purchasing"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { RecordTable } from "@/components/record-table"
import { pageInfo, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Suppliers" }

export default async function SuppliersPage({ searchParams }: PageProps<"/purchasing/suppliers">) {
  const sp = await searchParams
  const table = tableParams(sp)
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )

  const [rows, canOrder] = await Promise.all([
    listSuppliers(orgId, { table }),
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

      <RecordTable
        scope={orgId}
        label="Suppliers"
        {...pageInfo(table, rows)}
        search="Supplier or email…"
        empty="No suppliers yet."
        columns={[
          { key: "supplier", label: "Supplier", sortable: true },
          { key: "terms", label: "Terms", sortable: true, secondary: true },
          { key: "lead", label: "Delivers in", sortable: true, secondary: true },
          { key: "orders", label: "Open orders", numeric: true },
        ]}
        rows={rows.map((s) => {
          return {
            id: s.id,
            label: s.name,
            links: [{ label: "Open record", href: `/purchasing/suppliers/${s.id}` }],
            cells: {
              supplier: (
                <>
                  <Link
                    href={`/purchasing/suppliers/${s.id}`}
                    className="font-medium hover:underline"
                  >
                    {s.name}{" "}
                    {s.businessRef && (
                      <span className="block font-mono text-xs font-normal text-muted-foreground">
                        {s.businessRef}
                      </span>
                    )}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {s.isCustomer ? "Also a customer" : (s.email ?? s.supplierCurrency)}
                  </span>
                </>
              ),
              terms: <>{s.paymentTermsDays} days</>,
              lead: <>{s.leadTimeDays} days</>,
              orders: <div className="text-right tabular-nums">{s.openOrders}</div>,
            },
          }
        })}
      />
    </>
  )
}
