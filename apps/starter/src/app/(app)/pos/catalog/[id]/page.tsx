import { can, requirePermission } from "@coredesk/auth/guards"
import { db } from "@coredesk/db"
import { catalogItem } from "@coredesk/db/schema"
import { formatMoney } from "@coredesk/pos"
import { Card, PageHeader } from "@coredesk/ui/card"
import { and, eq } from "drizzle-orm"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { CustomDetails } from "@/components/custom-fields"
import { QRLabel } from "@/components/qr-label"
import { RecordDetail } from "@/components/record-detail"
import { RecordReference } from "@/components/record-reference"
import { recordFields } from "@/lib/custom-record"
import { currentFeatures } from "@/lib/features"
import { activeCatalog } from "@/lib/record-access"

export const metadata: Metadata = { title: "Catalog item" }

export default async function CatalogItemPage({ params }: PageProps<"/pos/catalog/[id]">) {
  const { orgId } = await requirePermission({ pos: ["read"] }).catch(() => notFound())
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const { business } = await currentFeatures()
  const [item] = await db
    .select()
    .from(catalogItem)
    .where(and(activeCatalog(orgId, business.currency), eq(catalogItem.id, id)))
  if (!item) notFound()
  const manage = await can({ pos: ["manage"] })
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6 [overflow-wrap:anywhere]">
      <Link
        href={manage ? "/pos/catalog" : "/pos"}
        className="w-fit text-sm text-blue-700 hover:underline dark:text-blue-300"
      >
        ← {manage ? "Item catalog" : "Back to registers"}
      </Link>
      <PageHeader
        title={item.name}
        actions={
          <QRLabel
            name={item.name}
            value={item.barcode || item.sku}
            reference={item.barcode || item.sku}
          />
        }
        description={item.kind === "service" ? "Service" : "Non-stock item"}
      />
      <RecordDetail type="catalog_item" id={id}>
        <Card>
          <dl className="divide-y text-sm">
            {Object.entries({
              SKU: <RecordReference code={item.sku} />,
              Price: formatMoney(item.priceCents, item.currency) + " per " + item.unit,
              Barcode: item.barcode,
              Category: item.category,
              Description: item.description,
            }).map(
              ([label, value]) =>
                value && (
                  <div
                    className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 py-3 first:pt-0 last:pb-0"
                    key={label}
                  >
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
        </Card>
        <CustomDetails
          data={await recordFields(orgId, "catalog_item", id)}
          catalogId={manage ? id : undefined}
        />
      </RecordDetail>
    </div>
  )
}
