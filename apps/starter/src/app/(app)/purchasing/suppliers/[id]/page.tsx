import { can, requirePermission } from "@templates/auth/guards"
import { supplierBalance } from "@templates/payables"
import { formatMoney, getSupplier, listOrders, purchasingOptions } from "@templates/purchasing"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { OrderStatus, SupplierForm, SupplierPrices } from "@/components/purchasing"
import { RecordDetail } from "@/components/record-detail"
import { RecordReference } from "@/components/record-reference"
import { deskAccess } from "@/lib/desk-access"

export const metadata: Metadata = { title: "Supplier" }

export default async function SupplierPage({ params }: PageProps<"/purchasing/suppliers/[id]">) {
  const { id } = await params
  const { orgId } = await requirePermission({ purchase: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const s = await getSupplier(orgId, id)
  if (!s) notFound()
  const { allowed } = await deskAccess()
  const showCustomer = s.isCustomer && allowed.includes("/customers")
  const [canOrder, canSeeBills, orders, options] = await Promise.all([
    can({ purchase: ["order"] }),
    allowed.includes("/payables/bills"),
    listOrders(orgId, { supplierId: id, limit: 20 }),
    purchasingOptions(orgId),
  ])
  const owed = canSeeBills ? await supplierBalance(orgId, id) : []
  return (
    <>
      <Link href="/purchasing/suppliers" className="text-sm text-muted-foreground hover:underline">
        ← Suppliers
      </Link>
      <RecordReference code={s.businessRef} />
      <PageHeader
        title={s.name}
        description={`${showCustomer ? "Also a customer" : "Supplier"}${owed.length ? ` · owed ${owed.map((o) => formatMoney(o.cents, o.currency)).join(", ")}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={"/contacts/record/" + s.id}
              className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-accent"
            >
              Contact profile
            </Link>
            {showCustomer && (
              <Link
                href={`/customers/${s.id}`}
                className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-accent"
              >
                Customer page
              </Link>
            )}
            {canOrder && (
              <Link
                href={`/purchasing/orders/new?supplier=${s.id}`}
                className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
              >
                New order
              </Link>
            )}
          </div>
        }
      />
      <RecordDetail
        type="supplier"
        id={id}
        activity={
          <Card className="grid gap-3 p-5">
            <h2 className="font-semibold">Orders</h2>
            {orders.length === 0 ? (
              <EmptyState compact className="p-0" title="No orders yet." />
            ) : (
              <ul className="divide-y text-sm">
                {orders.map(({ po }) => (
                  <li key={po.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/purchasing/orders/${po.id}`} className="hover:underline">
                      <span className="font-medium">{po.number}</span> · {po.orderDate}
                    </Link>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">
                        {formatMoney(po.totalCents, po.currency)}
                      </span>
                      <OrderStatus status={po.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        }
      >
        <div className="grid gap-6 xl:grid-cols-2">
          <Card className="grid content-start gap-4 p-5">
            <h2 className="font-semibold">Details</h2>
            {canOrder ? (
              <SupplierForm
                id={s.id}
                initial={{
                  name: s.name,
                  email: s.email ?? "",
                  phone: s.phone ?? "",
                  address: s.address ?? "",
                  addressBook: s.addressBook,
                  paymentTermsDays: s.profile.paymentTermsDays,
                  leadTimeDays: s.profile.leadTimeDays,
                  currency: s.profile.currency,
                  taxId: s.profile.taxId ?? "",
                  notes: s.profile.notes ?? "",
                }}
              />
            ) : (
              <dl className="grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
                <dt className="text-muted-foreground">Pays after</dt>
                <dd>{s.profile.paymentTermsDays} days</dd>
                <dt className="text-muted-foreground">Delivers in</dt>
                <dd>{s.profile.leadTimeDays} days</dd>
                <dt className="text-muted-foreground">Email</dt>
                <dd>{s.email ?? "—"}</dd>
              </dl>
            )}
          </Card>
          <Card className="grid content-start gap-4 p-5">
            <h2 className="font-semibold">Price list</h2>
            <SupplierPrices
              supplierId={s.id}
              currency={s.profile.currency}
              prices={s.prices}
              products={options.products}
              canEdit={canOrder}
            />
          </Card>
        </div>
      </RecordDetail>
    </>
  )
}
