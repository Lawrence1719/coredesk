import { requireOrg } from "@templates/auth/guards"
import { countries } from "@templates/db/address"
import { PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { GeographyPreview } from "@/components/geography-preview"
import { RecordTable } from "@/components/record-table"
import { calculatedPage, tableParams } from "@/lib/table"

export const metadata: Metadata = { title: "Geography" }

export default async function GeographyPage({ searchParams }: PageProps<"/settings/geography">) {
  const { orgId } = await requireOrg()
  const sp = await searchParams
  const country =
    typeof sp.country === "string" && Object.hasOwn(countries, sp.country) ? sp.country : null
  const { rows, pagination } = calculatedPage(
    Object.entries(countries).map(([code, name]) => ({ code, name })),
    tableParams(sp),
    (r) => r.name + " " + r.code,
    { name: (r) => r.name, code: (r) => r.code },
  )
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="Geography"
        description="Find a country or territory and preview how its addresses appear on documents."
      />
      {country ? (
        <GeographyPreview key={country} country={country} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Countries and territories</h2>
            <Link
              className="text-sm underline underline-offset-4"
              href="/settings/geography?country=PH"
            >
              Browse Philippine regions
            </Link>
          </div>
          <RecordTable
            scope={orgId}
            label="Countries and territories"
            {...pagination}
            search="Search country or code…"
            columns={[
              { key: "name", label: "Country or territory", sortable: true },
              { key: "code", label: "Code", sortable: true },
              { key: "areas", label: "Area selection" },
            ]}
            rows={rows.map(({ code, name }) => ({
              id: code,
              label: name,
              links: [{ label: "Preview address", href: "/settings/geography?country=" + code }],
              cells: {
                name: (
                  <Link
                    className="font-medium hover:underline"
                    href={"/settings/geography?country=" + code}
                  >
                    {name}
                  </Link>
                ),
                code,
                areas: code === "PH" ? "Regional lists or manual" : "Manual entry",
              },
            }))}
          />
        </>
      )}
    </div>
  )
}
