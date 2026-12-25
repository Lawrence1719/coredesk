import { PageHeader } from "@templates/ui/card"
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  ContactRound,
  CopyCheck,
  MapPin,
  UserRound,
} from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ContactActions, ContactDirectory } from "@/components/contact-directory"
import { contactAccess, overview } from "@/lib/contacts"

export const metadata = { title: "Contacts" }
export default async function Contacts({ searchParams }: PageProps<"/contacts">) {
  const a = await contactAccess()
  if (!a.customers && !a.suppliers) notFound()
  const s = await overview(a)
  const filters = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  )
  const stats = [
    { label: "All contacts", view: "all", n: s.total, Icon: ContactRound },
    { label: "Companies", view: "companies", n: s.companies, Icon: Building2 },
    { label: "People", view: "people", n: s.people, Icon: UserRound },
    { label: "Addresses", view: "addresses", n: s.addresses, Icon: MapPin },
  ]
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Contacts"
        description="Find the people and companies you do business with."
        actions={<ContactActions access={a} />}
      />
      <section
        aria-label="Directory totals"
        className="grid grid-cols-2 overflow-hidden rounded-xl border lg:grid-cols-4"
      >
        {stats.map(({ label, view, n, Icon }) => (
          <Link
            key={view}
            href={"/contacts/" + view}
            className="group grid gap-2 border-r border-b p-4 even:border-r-0 hover:bg-accent sm:p-5 lg:border-b-0 lg:even:border-r lg:last:border-r-0 max-lg:nth-last-[-n+2]:border-b-0"
          >
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon className="size-4" />
              {label}
              <ArrowUpRight className="ml-auto size-4 opacity-0 group-hover:opacity-100" />
            </span>
            <span className="text-2xl font-semibold tabular-nums">{n}</span>
          </Link>
        ))}
      </section>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
        {a.customers && (
          <Link className="hover:underline" href="/contacts/customers">
            Customers <b className="ml-1 tabular-nums">{s.customers}</b>
          </Link>
        )}
        {a.suppliers && (
          <Link className="hover:underline" href="/contacts/suppliers">
            Suppliers <b className="ml-1 tabular-nums">{s.suppliers}</b>
          </Link>
        )}
        <Link
          href="/contacts/duplicates"
          className="flex items-center gap-2 hover:underline sm:ml-auto"
        >
          <CopyCheck className="size-4" />
          {s.duplicates} possible duplicate{s.duplicates === 1 ? "" : "s"}
          <ArrowRight className="size-4" />
        </Link>
      </div>
      <ContactDirectory access={a} view="all" filters={filters} compact />
    </div>
  )
}
