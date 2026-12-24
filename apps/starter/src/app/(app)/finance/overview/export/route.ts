import { AuthError } from "@templates/auth/guards"
import { SOURCE_LABELS } from "@templates/ledger"
import { parseRange } from "@templates/reports"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"
import { financeExport } from "@/lib/workspace-overview"

export async function GET(request: Request) {
  const range = parseRange(new URL(request.url).searchParams.get("range"))
  const report = await financeExport(range).catch((error) => {
    if (error instanceof AuthError) return null
    throw error
  })
  if (!report)
    return new Response("No cash report available.", {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    })
  const { series, sources, timeZone } = report
  // Source columns carry the entry's sign. Out is the net amount spent, as on screen.
  return spreadsheetResponse(request, `cash-flow-${range.preset}`, [
    ["Date", "Time zone", "Currency", "In", "Out", "Net", ...sources.map((s) => SOURCE_LABELS[s])],
    ...series.flatMap(({ currency, days }) =>
      days.map((d) => [
        d.day,
        timeZone,
        currency,
        d.inCents / 100,
        d.outCents / 100,
        d.netCents / 100,
        ...sources.map((s) => d.bySource[s] / 100),
      ]),
    ),
  ])
}
