import { can } from "@templates/auth/guards"
import {
  datedMaterials,
  formatMoney,
  formatQuantity,
  materialRegister,
} from "@templates/production"
import { Button } from "@templates/ui/button"
import { Card, PageHeader } from "@templates/ui/card"
import { DatePicker } from "@templates/ui/date-picker"
import { EmptyState } from "@templates/ui/states"
import Link from "next/link"
import { redirect } from "next/navigation"
import { z } from "zod"
import { deskAccess } from "@/lib/desk-access"

export const metadata = { title: "Materials & WIP" }

type Row = {
  key: string
  name: string
  orderId: string
  number: string
  site: string
  dueOn: string | null
  note?: string | null
  values: string[]
  short?: boolean
}
function Register({ columns, rows }: { columns: string[]; rows: Row[] }) {
  return (
    <Card className="min-w-0 overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground max-md:sr-only">
          <tr>
            <th className="px-4 py-3 font-medium">Material / order</th>
            {columns.map((c) => (
              <th className="px-3 py-3 text-right font-medium" key={c}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y max-md:block">
          {rows.map((r) => (
            <tr key={r.key} className="max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-4">
              <th
                scope="row"
                className="text-left font-normal max-md:col-span-full md:px-4 md:py-3"
              >
                <Link
                  className="font-medium hover:underline"
                  href={"/production/work-orders/" + r.orderId}
                >
                  {r.name} · {r.number}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {r.site}
                  {r.dueOn && " · Due " + r.dueOn}
                </p>
                {r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}
              </th>
              {r.values.map((v, i) => (
                <td
                  key={columns[i]}
                  className={
                    "tabular-nums md:px-3 md:py-3 md:text-right " +
                    (r.short && columns[i] === "Short" ? "font-medium text-danger" : "")
                  }
                >
                  <span className="block text-xs text-muted-foreground md:hidden">
                    {columns[i]}
                  </span>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
export default async function MaterialsPage({ searchParams }: PageProps<"/production/materials">) {
  const desk = await deskAccess()
  if (!desk.allowed.includes("/production/materials")) redirect("/dashboard")
  const through = z.iso.date().safeParse((await searchParams).through).data
  const canCost = await can({ production: ["cost"] })
  const [lines, plan] = await Promise.all([materialRegister(desk), datedMaterials(desk, through)])
  return (
    <>
      <PageHeader
        title="Materials & WIP"
        description="Open a work order to reserve or return inputs. Free stock is shared at each location. Work in progress (WIP) is issued material not yet used."
      />
      {lines.length ? (
        <Register
          columns={["Free at site", "Reserved", "Used", "WIP", ...(canCost ? ["WIP cost"] : [])]}
          rows={lines.map((r) => ({
            ...r,
            key: r.materialId,
            values: [
              ...[r.freeMilli, r.reservedMilli, r.usedMilli, r.wipMilli].map((n) =>
                formatQuantity(n, r.unit),
              ),
              ...(canCost ? [formatMoney(r.wipCents, r.currency)] : []),
            ],
          }))}
        />
      ) : (
        <EmptyState
          title="No active tracked orders"
          description="Release a work order created with material tracking enabled."
        />
      )}
      <section className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Due-date planning</h2>
          <form className="flex flex-wrap items-center gap-2">
            <DatePicker
              key={through}
              name="through"
              aria-label="Due through"
              placeholder="All due dates"
              defaultValue={through}
              className="w-44"
            />
            <Button variant="ghost" type="submit">
              Apply
            </Button>
          </form>
        </div>
        <p className="text-sm text-muted-foreground">
          All dated open orders, including drafts. Need excludes issues and holds. Free stock and
          expected receipts at this site are allocated once, earliest due first. Expected stock
          cannot be picked yet.
        </p>
        {plan.length ? (
          <Register
            columns={["Need", "From stock", "Expected", "Short", "Order by"]}
            rows={plan.map((r, i) => ({
              ...r,
              key: r.orderId + ":" + r.productId + ":" + i,
              note: r.parent ? "For " + r.parent : null,
              short: r.shortage > 0,
              values: [
                ...[r.need, r.freeApplied, r.expected, r.shortage].map((n) =>
                  formatQuantity(n, r.unit),
                ),
                r.orderBy ?? "—",
              ],
            }))}
          />
        ) : (
          <EmptyState
            title="No outstanding dated requirements"
            description="Check the due date filter or add a due date to a work order."
          />
        )}
        <p className="text-xs text-muted-foreground">
          Order by uses the preferred supplier’s lead time when available. This preview doesn’t
          reserve stock or submit requests.{" "}
          <Link href="/production/planning" className="underline">
            View business-wide planning
          </Link>
        </p>
      </section>
    </>
  )
}
