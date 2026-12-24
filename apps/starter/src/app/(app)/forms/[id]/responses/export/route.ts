import { AuthError } from "@templates/auth/guards"
import { FormError, submissionsCsv } from "@templates/forms"
import { requireModulePermission } from "@/lib/module-access"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(req: Request, { params }: RouteContext<"/forms/[id]/responses/export">) {
  let ctx: Awaited<ReturnType<typeof requireModulePermission>>
  try {
    ctx = await requireModulePermission("forms", { response: ["read"] })
  } catch (e) {
    return new Response("Forbidden", { status: e instanceof AuthError ? e.status : 403 })
  }
  try {
    const csv = await submissionsCsv(ctx, (await params).id)
    return spreadsheetResponse(req, `responses`, csv)
  } catch (e) {
    if (e instanceof FormError) return new Response("Not found", { status: 404 })
    throw e
  }
}
