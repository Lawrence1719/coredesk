import { fieldColumns } from "@/lib/custom-record"
import "@/lib/retail"
import { listCatalogItems } from "@templates/catalog"
import { getPosSettings } from "@templates/pos"
import { requireModulePermission } from "@/lib/module-access"
import { sheetColumns } from "@/lib/spreadsheet"
import { spreadsheetResponse, templateResponse } from "@/lib/spreadsheet-export"

export async function GET(req: Request) {
  const ctx = await requireModulePermission("pos", { pos: ["manage"] }).catch(() => null)
  if (!ctx) return new Response("Forbidden", { status: 403 })
  if (new URL(req.url).searchParams.get("template") === "1")
    return templateResponse(req, "catalog", (await fieldColumns(ctx.orgId, "catalog_item")).head)
  const { currency } = await getPosSettings(ctx)
  const items = await listCatalogItems(ctx, currency)
  const extra = await fieldColumns(
    ctx.orgId,
    "catalog_item",
    items.map((r) => r.id),
  )
  return spreadsheetResponse(req, "pos-items", [
    [...sheetColumns("catalog"), ...extra.head],
    ...items.map((p) => [
      p.sku,
      p.name,
      p.unit,
      p.currency,
      p.priceCents / 100,
      p.kind,
      p.category,
      p.barcode,
      p.description,
      ...extra.cells(p.id),
    ]),
  ])
}
