import { can } from "@templates/auth/guards"
import { addressKinds } from "@templates/db/address"
import { PageHeader } from "@templates/ui/card"
import { ExportMenu } from "@templates/ui/export-menu"
import { Building2, Plus, UserRound } from "lucide-react"
import Link from "next/link"
import {
  addressText,
  type contactAccess,
  contactTags,
  directory,
  roles,
  type View,
} from "@/lib/contacts"
import { ContactMerge } from "./contact-merge"
import { RecordTable } from "./record-table"

type Access = Awaited<ReturnType<typeof contactAccess>>
type Filters = Record<string, string | undefined>
const titles: Record<View, [string, string]> = {
  all: ["All contacts", "Find a person or company across Sales and Buying."],
  customers: [
    "Customers",
    "Contacts you sell to. Open a profile to view the original sales record.",
  ],
  suppliers: ["Suppliers", "Contacts you buy from. Open a profile to view supplier details."],
  companies: ["Companies", "Business accounts and their contact details."],
  people: ["People", "Individual accounts and the people you work with at each company."],
  addresses: ["Address book", "Billing, shipping and other addresses from your contact records."],
  directory: [
    "Directory report",
    "Export a filtered list of accessible profiles, one row per directory contact.",
  ],
  duplicates: [
    "Possible duplicates",
    "Compare matching names, emails or phone numbers. A match alone doesn’t prove two records are the same.",
  ],
}
export async function ContactActions({ access: a, view }: { access: Access; view?: View }) {
  const [sales, buying] = await Promise.all([
    a.customers && view !== "suppliers" && can({ customer: ["write"] }),
    a.suppliers && view !== "customers" && can({ purchase: ["order"] }),
  ])
  const style = "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium"
  return (
    <div className="flex flex-wrap gap-2">
      {sales && (
        <Link href="/customers/new" className={style + " bg-primary text-primary-foreground"}>
          <Plus className="size-4" />
          Add customer
        </Link>
      )}
      {buying && (
        <Link
          href="/purchasing/suppliers/new"
          className={style + (sales ? " hover:bg-accent" : " bg-primary text-primary-foreground")}
        >
          <Plus className="size-4" />
          Add supplier
        </Link>
      )}
    </div>
  )
}
export async function ContactDirectory({
  access: a,
  view,
  filters,
  compact = false,
}: {
  access: Access
  view: View
  filters: Filters
  compact?: boolean
}) {
  const [result, tags] = await Promise.all([
    directory(a, view, filters),
    a.customers && view !== "duplicates" ? contactTags(a) : [],
  ])
  const [title, description] = titles[view]
  const address = view === "addresses",
    duplicate = view === "duplicates"
  const qs = new URLSearchParams()
  for (const k of ["tag", "q", "sort"]) if (filters[k]) qs.set(k, filters[k])
  const exportUrl = view === "directory" ? "/contacts/export?" + qs.toString() : undefined
  const options = (labels: string[]) => labels.map((value) => ({ label: value, value }))
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      {compact ? (
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Contact directory</h2>
          <Link className="text-sm underline underline-offset-4" href="/contacts/all">
            All contacts
          </Link>
        </div>
      ) : (
        <PageHeader
          title={title}
          description={description}
          actions={
            exportUrl ? (
              <ExportMenu href={exportUrl} />
            ) : duplicate ? undefined : (
              <ContactActions access={a} view={view} />
            )
          }
        />
      )}
      <RecordTable
        scope={a.orgId}
        label={title}
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
        search={address ? "Search contacts or addresses…" : "Name, code, email or phone…"}
        filters={[
          ...(tags.length
            ? [{ key: "tag", label: "All tags", options: options(tags.map((t) => t.label)) }]
            : []),
          ...(address
            ? [
                { key: "type", label: "Address type", options: options([...addressKinds]) },
                {
                  key: "use",
                  label: "Any use",
                  options: [
                    { label: "Billing default", value: "billing" },
                    { label: "Shipping default", value: "shipping" },
                  ],
                },
              ]
            : []),
        ]}
        exportUrl={exportUrl}
        empty={
          duplicate
            ? "No possible duplicates."
            : address
              ? "No addresses found."
              : "No matching contacts."
        }
        emptyDescription={
          duplicate
            ? "Records with the same name, email or phone will appear here."
            : address
              ? "Add an address on a customer or supplier record."
              : "Try a different search or add a customer or supplier."
        }
        columns={[
          { key: "name", label: duplicate ? "First record" : "Name", sortable: true },
          ...(duplicate
            ? [
                { key: "match", label: "Possible match" },
                { key: "reason", label: "Matched on", secondary: true },
              ]
            : address
              ? [
                  { key: "address", label: "Address" },
                  { key: "use", label: "Defaults", secondary: true },
                ]
              : [
                  { key: "role", label: "Relationship" },
                  { key: "email", label: "Email", sortable: true, secondary: true },
                  { key: "phone", label: "Phone", secondary: true },
                  ...(view === "directory" ? [{ key: "code", label: "Code", sortable: true }] : []),
                ]),
        ]}
        rows={result.rows.map((r) => {
          const href = "/contacts/record/" + r.root
          const Icon = r.kind === "person" ? UserRound : Building2
          return {
            id: r.key,
            label: r.name,
            links: [{ label: "Open profile", href }],
            cells: {
              name: (
                <Link href={href} className="flex items-start gap-2 hover:underline">
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                    <span className="font-medium">{r.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {[
                        !duplicate && r.related,
                        view !== "directory" && r.code,
                        r.originals > 1 && r.originals + " records",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </Link>
              ),
              role: roles(r),
              email: r.email ?? "—",
              phone: r.phone ?? "—",
              code: r.code ?? "—",
              ...(r.entry
                ? {
                    address: (
                      <div className="whitespace-pre-line">
                        <span className="block text-xs text-muted-foreground">{r.entry.kind}</span>
                        {addressText(r.entry)}
                      </div>
                    ),
                    use:
                      [r.entry.billing && "Billing", r.entry.shipping && "Shipping"]
                        .filter(Boolean)
                        .join(" · ") || "—",
                  }
                : {}),
              ...(duplicate && r.matchId && r.related && r.matchVersion
                ? {
                    match: (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link className="hover:underline" href={"/contacts/record/" + r.matchId}>
                          {r.related}
                          <span className="block text-xs text-muted-foreground">{r.matchCode}</span>
                        </Link>
                        {a.owner ? (
                          <ContactMerge
                            orgId={a.orgId}
                            left={{
                              id: r.id,
                              name: r.name,
                              version: r.version,
                              code: r.code,
                              email: r.email,
                              phone: r.phone,
                              originals: r.originals,
                            }}
                            right={{
                              id: r.matchId,
                              name: r.related,
                              version: r.matchVersion,
                              code: r.matchCode,
                              email: r.matchEmail,
                              phone: r.matchPhone,
                              originals: r.matchOriginals ?? 1,
                            }}
                          />
                        ) : null}
                      </div>
                    ),
                    reason: r.reason,
                  }
                : {}),
            },
          }
        })}
      />
    </div>
  )
}
