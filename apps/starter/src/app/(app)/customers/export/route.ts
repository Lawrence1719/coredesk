import { AuthError, can } from "@templates/auth/guards"
import { customerFilterSchema, customersCsv } from "@templates/crm"
import { fieldColumns } from "@/lib/custom-record"
import { requireModulePermission } from "@/lib/module-access"
import { exportSelection, spreadsheetResponse, templateResponse } from "@/lib/spreadsheet-export"

export async function GET(req: Request) {
  let ctx: Awaited<ReturnType<typeof requireModulePermission>>
  try {
    ctx = await requireModulePermission("crm", { customer: ["read"] })
  } catch (e) {
    return new Response("Forbidden", { status: e instanceof AuthError ? e.status : 403 })
  }
  const params = new URL(req.url).searchParams
  if (params.get("template") === "1")
    return (await can({ customer: ["write"] }))
      ? templateResponse(req, "customers", (await fieldColumns(ctx.orgId, "customer")).head)
      : new Response("Forbidden", { status: 403 })
  const selected = exportSelection(params)
  if (!selected.success) return new Response("Invalid selection", { status: 400 })
  const filter = customerFilterSchema.parse(Object.fromEntries(params))
  const csv = await customersCsv(
    { orgId: ctx.orgId, userId: ctx.user.id },
    filter,
    selected.data,
    (ids) => fieldColumns(ctx.orgId, "customer", ids),
  )
  return spreadsheetResponse(req, `customers`, csv)
}
