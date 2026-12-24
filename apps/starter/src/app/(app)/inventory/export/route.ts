import { fieldColumns } from "@/lib/custom-record"
import "@/lib/retail"
import { can } from "@templates/auth/guards"
import { exportProducts, productFilterSchema } from "@templates/inventory"
import { requireModulePermission } from "@/lib/module-access"
import { sheetColumns } from "@/lib/spreadsheet"
import { exportSelection, spreadsheetResponse, templateResponse } from "@/lib/spreadsheet-export"

export async function GET(req: Request) {
  const ctx = await requireModulePermission("inventory", { inventory: ["read"] }).catch(() => null)
  if (!ctx) return new Response("Forbidden", { status: 403 })
  const params = new URL(req.url).searchParams
  if (params.get("template") === "1")
    return (await can({ inventory: ["manage"] }))
      ? templateResponse(req, "products", (await fieldColumns(ctx.orgId, "product")).head)
      : new Response("Forbidden", { status: 403 })
  const selected = exportSelection(params)
  if (!selected.success) return new Response("Invalid selection", { status: 400 })
  const filter = productFilterSchema.parse(Object.fromEntries(params))
  const { rows } = await exportProducts(ctx, filter, selected.data)
  const extra = await fieldColumns(
    ctx.orgId,
    "product",
    rows.map((r) => r.id),
  )
  return spreadsheetResponse(req, "products", [
    [...sheetColumns("products"), "on_hand", "status", ...extra.head],
    ...rows.map((p) => [
      p.sku,
      p.name,
      p.unit,
      p.currency,
      p.priceCents / 100,
      p.category,
      p.barcode,
      p.description,
      p.costCents / 100,
      p.reorderPointMilli / 1000,
      p.reorderQtyMilli / 1000,
      p.replenishment,
      p.onHandMilli / 1000,
      p.status,
      ...extra.cells(p.id),
    ]),
  ])
}
