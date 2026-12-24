import { AuthError } from "@templates/auth/guards"
import { movementsCsv } from "@templates/inventory"
import { requireModulePermission } from "@/lib/module-access"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(req: Request) {
  let ctx: Awaited<ReturnType<typeof requireModulePermission>>
  try {
    ctx = await requireModulePermission("inventory", { inventory: ["read"] })
  } catch (e) {
    return new Response("Forbidden", { status: e instanceof AuthError ? e.status : 403 })
  }
  const filter = Object.fromEntries(new URL(req.url).searchParams)
  const csv = await movementsCsv(ctx, filter)
  return spreadsheetResponse(req, `stock-movements`, csv, [5, 6])
}
