import { can, requirePermission } from "@coredesk/auth/guards"
import { getMembership, MembershipError } from "@coredesk/memberships"
import {
  formatCardCode,
  formatMoney,
  formatPeriod,
  formatVisits,
  PAID_VIA_LABELS,
} from "@coredesk/memberships/definitions"
import { Card } from "@coredesk/ui/card"
import { EmptyState } from "@coredesk/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import {
  CheckInHereButton,
  MembershipActions,
  StateBadge,
  VoidCheckInButton,
} from "@/components/memberships"
import { CardQR } from "@/components/qr-label"
import { RecordDetail } from "@/components/record-detail"
import { RecordReference } from "@/components/record-reference"
import { ServicePayment } from "@/components/service-collections"
import { deskAccess } from "@/lib/desk-access"
import { serviceBalances } from "@/lib/service-collections"

export const metadata: Metadata = { title: "Membership" }

const longDay = (d: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  )

export default async function MembershipPage({ params }: PageProps<"/memberships/[id]">) {
  const { orgId } = await requirePermission({ membership: ["read"] }).catch(() =>
    redirect("/dashboard"),
  )
  const { id } = await params
  const { allowed } = await deskAccess()
  const showInvoices = allowed.includes("/invoices")
  const data = await getMembership({ orgId }, id).catch((e) => {
    if (e instanceof MembershipError && e.status === 404) notFound()
    throw e
  })
  const charges = new Map(
    (await serviceBalances(orgId, "membership", id)).map((bill) => [bill.refId, bill]),
  )
  const [canSell, canDesk, canManage] = await Promise.all([
    can({ membership: ["sell"] }),
    can({ membership: ["checkin"] }),
    can({ membership: ["manage"] }),
  ])
  const { membership: m, plan, customer: c } = data
  const stamp = new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: data.timeZone,
  })

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/memberships" className="text-sm text-muted-foreground hover:underline">
            ← Memberships
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{c?.name}</h1>{" "}
          <RecordReference code={m.businessRef} />
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {plan?.name} <StateBadge state={data.state} />
          </p>
        </div>
        {canDesk && m.status === "active" && <CheckInHereButton id={m.id} />}
      </div>

      <RecordDetail
        type="membership"
        id={id}
        activity={
          <div className="grid gap-6 md:grid-cols-2">
            <section aria-labelledby="visits" className="grid content-start gap-3">
              <h2 id="visits" className="font-semibold">
                Recent visits
              </h2>
              <Card className="overflow-hidden p-0">
                {data.checkIns.length === 0 ? (
                  <EmptyState title="No visits yet." />
                ) : (
                  <ul className="divide-y text-sm">
                    {data.checkIns.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 px-4 py-2">
                        <span className={v.voidedAt ? "text-muted-foreground line-through" : ""}>
                          {stamp.format(v.at)}
                          <span className="text-muted-foreground">
                            {" "}
                            · {v.method === "card" ? "card" : "desk"}
                            {v.byName ? ` · ${v.byName}` : ""}
                          </span>
                        </span>
                        {canManage && !v.voidedAt && <VoidCheckInButton id={v.id} />}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </section>
            <section aria-labelledby="history" className="grid content-start gap-3">
              <h2 id="history" className="font-semibold">
                Membership history
              </h2>
              <Card className="grid gap-4 p-4 text-sm">
                <ol className="grid gap-1.5 text-muted-foreground">
                  {data.events.map((e) => (
                    <li key={e.id}>
                      <span className="text-foreground">{e.body}</span> ·{" "}
                      {stamp.format(e.createdAt)}
                    </li>
                  ))}
                </ol>
              </Card>
            </section>
          </div>
        }
      >
        <div className="grid gap-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <Card className="grid content-start gap-4 p-5">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Current period</dt>
                <dd className="font-medium">
                  {longDay(m.periodStart)} – {longDay(m.periodEnd)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Visits this period</dt>
                <dd className="font-medium tabular-nums">
                  {data.visitsUsed}
                  {plan?.visitLimit ? ` of ${plan.visitLimit} (${data.visitsLeft} left)` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Plan</dt>
                <dd>
                  {plan &&
                    `${formatMoney(plan.priceCents, plan.currency)} ${formatPeriod(plan)} · ${formatVisits(plan.visitLimit)}`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Member since</dt>
                <dd>{longDay(m.startedOn)}</dd>
              </div>
              {m.status === "paused" && m.pausedOn && (
                <div className="col-span-2 text-warning">
                  Paused since {longDay(m.pausedOn)}. The days paused are added back on resume.
                </div>
              )}
              {m.status === "cancelled" && (
                <div className="col-span-2 text-muted-foreground">
                  Cancelled {m.cancelledAt ? stamp.format(m.cancelledAt) : ""}: {m.cancelReason}
                </div>
              )}
            </dl>
            {canSell && plan && (
              <MembershipActions
                id={m.id}
                status={m.status}
                periodEnd={m.periodEnd}
                autoRenew={m.autoRenew}
                hasEmail={!!c?.email}
                canManage={canManage}
                price={formatMoney(plan.priceCents, plan.currency)}
              />
            )}
          </Card>

          <Card className="grid content-start gap-2 p-5">
            <h2 className="font-semibold">Card</h2>
            <CardQR token={m.cardToken} />
            <p className="break-all font-mono text-lg tracking-wider">
              {formatCardCode(m.cardToken)}
            </p>
            <p className="text-sm text-muted-foreground">
              Scan or type this at the desk. The member's own card page is{" "}
              <a
                href={`/m/${m.cardToken}`}
                target="_blank"
                rel="noreferrer noopener"
                className="underline"
              >
                here
              </a>
              ; keep the link private.
            </p>
            {c && (
              <p className="text-sm">
                <Link href={`/customers/${c.id}`} className="underline">
                  Customer record
                </Link>
                {c.email && <span className="text-muted-foreground"> · {c.email}</span>}
              </p>
            )}
          </Card>
          <Card className="grid gap-3 p-5 text-sm md:col-span-2">
            <h2 className="font-semibold">Payments by period</h2>
            <ul className="grid divide-y">
              {data.periods.map((p) => {
                const bill = charges.get(p.id)
                return (
                  <li key={p.id} className="grid gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span>
                        {longDay(p.startDay)} – {longDay(p.endDay)}
                      </span>
                      {!bill && (
                        <span className="tabular-nums">
                          {p.paidVia === "free" || !p.priceCents ? (
                            "Free"
                          ) : (
                            <>
                              {formatMoney(p.priceCents, p.currency)} ·{" "}
                              {p.invoiceId && showInvoices ? (
                                <Link href={`/invoices/${p.invoiceId}`} className="underline">
                                  View invoice
                                </Link>
                              ) : p.invoiceId ? (
                                "Invoiced"
                              ) : (
                                PAID_VIA_LABELS[p.paidVia]
                              )}
                            </>
                          )}
                        </span>
                      )}
                    </div>
                    {bill && <ServicePayment bill={bill} canCollect={canSell} />}
                  </li>
                )
              })}
            </ul>
          </Card>
        </div>
      </RecordDetail>
    </div>
  )
}
