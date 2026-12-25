import { can } from "@templates/auth/guards"
import { formatMoney } from "@templates/core"
import { Card, PageHeader } from "@templates/ui/card"
import { ArrowLeft, ArrowUpRight, MapPin, Users } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ContactMerge } from "@/components/contact-merge"
import { CustomerRole } from "@/components/contact-role"
import { addressText, contactAccess, contactProfile, roles } from "@/lib/contacts"
import { recordFields } from "@/lib/custom-record"
export const metadata = { title: "Contact profile" }
const link = "inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
function Details({ email, phone }: { email: string | null; phone: string | null }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {email && (
        <a className="hover:underline" href={"mailto:" + email}>
          {email}
        </a>
      )}
      {phone && (
        <a className="hover:underline" href={"tel:" + phone}>
          {phone}
        </a>
      )}
    </div>
  )
}
export default async function Profile({ params }: PageProps<"/contacts/record/[id]">) {
  const a = await contactAccess()
  const data = await contactProfile(a, (await params).id)
  if (!data) notFound()
  const { primary, records, people, timeline, due, owed } = data
  const roleFields =
    records.length === 1 &&
    !primary.buyer &&
    primary.vendor &&
    a.customers &&
    (await can({ customer: ["write"] })) &&
    (await can({ purchase: ["order"] }))
      ? await recordFields(a.orgId, "customer", primary.id)
      : null
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 text-sm [overflow-wrap:anywhere]">
      <Link
        href="/contacts/all"
        className="flex w-fit items-center gap-2 text-muted-foreground hover:underline"
      >
        <ArrowLeft className="size-4" />
        All contacts
      </Link>
      <PageHeader
        title={primary.name}
        description={[
          primary.code,
          roles({ buyer: records.some((r) => r.buyer), vendor: records.some((r) => r.vendor) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <div className="grid min-w-0 content-start gap-4">
          {records.map((r, i) => (
            <Card key={r.id} className="grid min-w-0 gap-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{i ? r.name : "Contact details"}</h2>
                  {i > 0 && (
                    <p className="text-xs text-muted-foreground">{r.code} · Linked original</p>
                  )}
                </div>
                {i > 0 && a.owner && (
                  <ContactMerge
                    orgId={a.orgId}
                    left={{ ...r, originals: 1 }}
                    right={{ ...primary, originals: records.length }}
                    separate
                  />
                )}
              </div>
              <Details email={r.email} phone={r.phone} />
              {r.tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {r.tags.map((t) => (
                    <Link
                      className="rounded-md bg-muted px-2 py-1 text-xs hover:underline"
                      href={"/contacts/all?tag=" + encodeURIComponent(t)}
                      key={t}
                    >
                      {t}
                    </Link>
                  ))}
                </div>
              )}
              {r.address_book?.length
                ? r.address_book.map((entry, index) => (
                    <div key={entry.kind + index} className="space-y-1">
                      <p className="flex items-center gap-2 font-medium">
                        <MapPin className="size-4" />
                        {entry.kind}
                      </p>
                      <p className="whitespace-pre-line">{addressText(entry)}</p>
                      <p className="text-xs text-muted-foreground">
                        {[entry.billing && "Billing default", entry.shipping && "Shipping default"]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  ))
                : r.address && <p className="whitespace-pre-line">{r.address}</p>}
              <div className="flex flex-wrap items-center gap-4 border-t pt-3">
                {roleFields && <CustomerRole fields={roleFields} name={r.name} id={r.id} />}
                {r.buyer && (
                  <Link className={link} href={"/customers/" + r.id}>
                    Open customer
                    <ArrowUpRight className="size-4" />
                  </Link>
                )}
                {r.vendor && (
                  <Link className={link} href={"/purchasing/suppliers/" + r.id}>
                    Open supplier
                    <ArrowUpRight className="size-4" />
                  </Link>
                )}
              </div>
            </Card>
          ))}
          {people.length > 0 && (
            <Card className="space-y-3 p-5">
              <h2 className="flex items-center gap-2 font-semibold">
                <Users className="size-4" />
                Contact people
              </h2>
              {people.map((p) => (
                <div className="grid gap-1" key={p.id}>
                  <Link
                    className="font-medium hover:underline"
                    href={"/customers/" + p.customer_id}
                  >
                    {p.name}
                    {p.is_primary ? " · Main" : ""}
                  </Link>
                  <span className="text-muted-foreground">{p.title}</span>
                  <Details email={p.email} phone={p.phone} />
                </div>
              ))}
            </Card>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-4">
          {(due.length > 0 || owed.length > 0) && (
            <Card className="space-y-2 p-5">
              <h2 className="font-semibold">Outstanding balances</h2>
              {due.length > 0 && (
                <p>
                  Receivable · {due.map((r) => formatMoney(Number(r.cents), r.currency)).join(", ")}
                </p>
              )}
              {owed.length > 0 && (
                <p>Payable · {owed.map((r) => formatMoney(r.cents, r.currency)).join(", ")}</p>
              )}
            </Card>
          )}
          <Card className="grid min-w-0 gap-3 p-5">
            <h2 className="font-semibold">Recent activity</h2>
            {!timeline.length && <p className="text-muted-foreground">No activity to show yet.</p>}
            <ul className="divide-y">
              {timeline.map((e, i) => (
                <li key={e.href + e.at + i}>
                  <Link href={e.href} className="grid gap-1 py-3 hover:underline">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium capitalize">{e.label}</span>
                      <time className="text-xs text-muted-foreground">
                        {new Date(e.at).toLocaleDateString("en", {
                          dateStyle: "medium",
                          timeZone: "UTC",
                        })}
                      </time>
                    </div>
                    <p className="line-clamp-3 whitespace-pre-wrap">{e.detail}</p>
                    {e.currency && (
                      <span className="tabular-nums">
                        {formatMoney(Number(e.cents), e.currency)}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
