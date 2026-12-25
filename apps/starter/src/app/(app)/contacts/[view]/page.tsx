import { addressKinds } from "@templates/db/address"
import { Card, PageHeader } from "@templates/ui/card"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { ContactDirectory } from "@/components/contact-directory"
import { contactAccess, contactTags, directoryViews } from "@/lib/contacts"
export const metadata = { title: "Contact directory" }
export default async function ContactView({ params, searchParams }: PageProps<"/contacts/[view]">) {
  const { view } = await params
  const a = await contactAccess()
  if (!a.allowed.includes("/contacts/" + view)) notFound()
  if (view === "types") {
    const tags = await contactTags(a)
    const link = "inline-flex items-center gap-2 rounded-md border px-3 py-2 hover:bg-accent"
    return (
      <div className="grid gap-5 text-sm">
        <PageHeader
          title="Types & tags"
          description="Browse contacts by the labels already used in your business."
        />
        <Card className="grid gap-3">
          <h2 className="font-semibold">Contact types</h2>
          <div className="flex gap-2">
            <Link className={link} href="/contacts/people">
              People
            </Link>
            <Link className={link} href="/contacts/companies">
              Companies
            </Link>
          </div>
          {a.customers && (
            <p className="text-muted-foreground">
              Add a salutation such as Dr, Ms or Mx when editing a contact person on a customer
              record. Leave it blank if it isn’t needed.
            </p>
          )}
        </Card>
        <Card className="grid gap-3">
          <h2 className="font-semibold">Address types</h2>
          <div className="flex flex-wrap gap-2">
            {addressKinds.map((k) => (
              <Link className={link} href={"/contacts/addresses?type=" + k} key={k}>
                {k}
              </Link>
            ))}
          </div>
          <p className="text-muted-foreground">
            An address can be the billing or shipping default regardless of its type.
          </p>
        </Card>
        {a.customers && (
          <Card className="grid gap-3">
            <h2 className="font-semibold">Customer tags</h2>
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <Link
                  className={link}
                  key={t.label}
                  href={"/contacts/all?tag=" + encodeURIComponent(t.label)}
                >
                  {t.label} · {t.n}
                </Link>
              ))}
            </div>
            <p className="text-muted-foreground">
              Add or remove tags when you edit a customer in Sales.
            </p>
          </Card>
        )}
      </div>
    )
  }
  const parsed = z.enum(directoryViews).safeParse(view)
  if (!parsed.success) notFound()
  const filters = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  )
  return <ContactDirectory access={a} view={parsed.data} filters={filters} />
}
