import { parseRange } from "@templates/reports"
import { metricsToCsv } from "@templates/reports/server"
import { dashboardMetrics } from "@/lib/dashboard"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(request: Request) {
  const range = parseRange(new URL(request.url).searchParams.get("range"))
  const metrics = await dashboardMetrics(range)
  if (!metrics.length)
    return new Response("No reports available.", {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    })
  const csv = metricsToCsv(metrics)
  return spreadsheetResponse(request, `dashboard-${range.preset}`, csv, "metrics")
}
