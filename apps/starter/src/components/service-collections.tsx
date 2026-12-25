import { formatMoney } from "@templates/core"
import Link from "next/link"
import { deskAccess } from "@/lib/desk-access"
import { type ServiceBalance, type ServiceSource, serviceBalances } from "@/lib/service-collections"
import { RecordPayment } from "./service-payment"

export async function Collections({
  orgId,
  source,
  expanded,
}: {
  orgId: string
  source: ServiceSource
  expanded: boolean
}) {
  const bills = await serviceBalances(orgId, source)
  if (!bills.length) return null
  const { features } = await deskAccess()
  const dates = new Intl.DateTimeFormat("en", {
    timeZone: features.business.timeZone,
    dateStyle: "medium",
  })
  return (
    <details open={expanded} id="collections" className="rounded-xl border text-sm open:pb-2">
      <summary className="cursor-pointer px-4 py-3 font-medium">
        Outstanding payments ({bills.length})
      </summary>
      <ul className="max-h-72 divide-y overflow-auto border-t">
        {bills.map((bill) => (
          <li key={bill.refId}>
            <Link
              href={`/${source}s/${bill.parentId}#payment-${bill.refId}`}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-accent"
            >
              <span className="min-w-0 break-words">
                {bill.customer}{" "}
                <span className="text-muted-foreground">
                  ·{" "}
                  {bill.periodStart
                    ? "Starts " + bill.periodStart
                    : dates.format(new Date(bill.date))}
                </span>
              </span>
              <span className="tabular-nums">{formatMoney(bill.dueCents, bill.currency)} due</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  )
}

export async function ServicePayment({
  bill,
  canCollect,
}: {
  bill: ServiceBalance
  canCollect: boolean
}) {
  const { features } = await deskAccess()
  const dates = new Intl.DateTimeFormat("en", {
    timeZone: features.business.timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  })
  const money = (cents: number) => formatMoney(cents, bill.currency)
  return (
    <section id={"payment-" + bill.refId} className="grid scroll-mt-20 gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold tabular-nums">
            {bill.dueCents ? money(bill.dueCents) + " due" : "Paid in full"}
          </h3>
          <p className="text-muted-foreground tabular-nums">
            {money(bill.paidCents)} of {money(bill.totalCents)} received
          </p>
        </div>
        {canCollect && bill.dueCents > 0 && <RecordPayment bill={bill} />}
      </div>
      {bill.receipts.length > 0 && (
        <ul className="divide-y border-t">
          {bill.receipts.map((r) => (
            <li key={r.at} className="flex flex-wrap justify-between gap-2 pt-2">
              <span className="text-muted-foreground">
                {dates.format(new Date(r.at))} · {r.method}
              </span>
              <span className="tabular-nums">{money(r.cents)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
