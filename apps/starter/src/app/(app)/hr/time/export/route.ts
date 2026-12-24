import { AuthError } from "@templates/auth/guards"
import { timesheetCsv } from "@templates/hr"
import { isDay } from "@templates/hr/definitions"
import { requireModulePermission } from "@/lib/module-access"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(req: Request) {
  let ctx: Awaited<ReturnType<typeof requireModulePermission>>
  try {
    ctx = await requireModulePermission("hr", { hr: ["read"] })
  } catch (e) {
    return new Response("Forbidden", { status: e instanceof AuthError ? e.status : 403 })
  }
  const w = new URL(req.url).searchParams.get("week") ?? undefined
  const week = w && isDay(w) ? w : undefined
  const csv = await timesheetCsv({ orgId: ctx.orgId }, week)
  return spreadsheetResponse(req, `timesheet-${week ?? "this-week"}`, csv, [4])
}
