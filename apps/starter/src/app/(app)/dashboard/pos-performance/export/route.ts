import { AuthError } from "@templates/auth/guards"
import { parseRange } from "@templates/reports"
import { posPerformance } from "@/lib/pos-performance"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"

export async function GET(request: Request) {
  const range = parseRange(new URL(request.url).searchParams.get("range"))
  const report = await posPerformance(range).catch((error) => {
    if (error instanceof AuthError) return null
    throw error
  })
  if (!report)
    return new Response("No POS performance report available.", {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    })
  return spreadsheetResponse(request, `pos-performance-${range.preset}`, [
    [
      "From",
      "Through",
      "Time zone",
      "Journal started",
      "Currency",
      "Posted net sales",
      "Tax",
      "Tracked sales",
      "Known COGS",
      "Tracked gross profit",
      "Missing cost lines",
      "Unposted sales or refunds",
    ],
    ...report.totals.map((row) => [
      report.from,
      report.to,
      report.timeZone,
      report.started,
      row.currency,
      row.netSales / 100,
      row.tax / 100,
      row.trackedSales / 100,
      row.knownCost / 100,
      row.grossProfit === null ? null : row.grossProfit / 100,
      row.missing,
      row.skipped,
    ]),
  ])
}
