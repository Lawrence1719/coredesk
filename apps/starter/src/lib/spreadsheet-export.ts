import "server-only"
import Papa from "papaparse"
import { z } from "zod"
import { type ImportKind, sheetColumns } from "./spreadsheet"

export function exportSelection(params: URLSearchParams) {
  return z.array(z.uuid()).min(1).max(25).optional().safeParse(params.get("ids")?.split(","))
}

type Cell = string | number | null
type Data = Cell[][]

// Existing reports already have scoped, formula-escaped CSV projections.
// Decode only their own escaping for Excel text cells; never infer formulas or IDs.
function fromReport(csv: string, numeric: number[] | "metrics"): Data {
  const result = Papa.parse<string[]>(csv, { delimiter: ",", newline: "\n" })
  if (result.errors.length) throw new Error("Invalid report data")
  return result.data.map((row, r) =>
    row.map((cell, i) => {
      const text = cell.replace(/^'(?=[=+\-@\t\r])/, "")
      if (
        r &&
        (numeric === "metrics" ? i > 0 : numeric.includes(i)) &&
        text &&
        Number.isFinite(Number(text))
      )
        return Number(text)
      return text
    }),
  )
}

function encode(rows: Data) {
  return Papa.unparse(
    rows.map((row) =>
      row.map((v) =>
        typeof v === "string" && /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(v) ? "'" + v : v,
      ),
    ),
    { quotes: true, newline: "\r\n" },
  )
}

export async function spreadsheetResponse(
  req: Request,
  name: string,
  data: string | Data,
  numeric: number[] | "metrics" = [],
) {
  const format = new URL(req.url).searchParams.get("format") ?? "csv"
  if (format !== "csv" && format !== "xlsx")
    return new Response("Choose CSV or Excel.", { status: 400 })
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.${format}"`,
  }
  if (format === "csv")
    return new Response(typeof data === "string" ? data : encode(data), {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" },
    })
  const rows = typeof data === "string" ? fromReport(data, numeric) : data
  const { default: Excel } = await import("exceljs")
  const book = new Excel.Workbook()
  const sheet = book.addWorksheet("Data", {
    views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
  })
  const fields = rows[0]!
  sheet.columns = fields.map((field, i) => ({
    width: Math.min(
      46,
      Math.max(15, ...rows.slice(0, 100).map((row) => String(row[i] ?? "").length + 4)),
    ),
    style: {
      numFmt: ["sku", "barcode", "phone"].includes(String(field))
        ? "@"
        : ["cost", "price", "hours"].includes(String(field))
          ? "#,##0.00"
          : "General",
    },
  }))
  sheet.addRows(rows)
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: rows.length, column: fields.length },
  }
  const header = sheet.getRow(1)
  header.height = 24
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1C3554" } }
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } }
    cell.alignment = { vertical: "middle", indent: 1 }
  })
  const bytes = await book.xlsx.writeBuffer()
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  })
}
export function templateResponse(req: Request, kind: ImportKind, columns: string[] = []) {
  return spreadsheetResponse(req, kind + "-template", [[...sheetColumns(kind), ...columns]])
}
