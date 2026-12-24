import { unzipSync } from "fflate"
import Papa from "papaparse"
import { type ImportRow, maxBytes, maxColumns, maxRows } from "./spreadsheet"

export class SheetError extends Error {}

function readCsv(text: string) {
  const parsed = Papa.parse<string[]>(text.replace(/[\r\n]+$/, ""), {
    delimitersToGuess: [",", ";", "\t"],
    preview: maxRows + 2,
  })
  if (parsed.errors.some((e) => e.code !== "UndetectableDelimiter"))
    throw new SheetError("Check the delimiters and quotation marks in your CSV.")
  return parsed.data.map((values, i) => ({
    line: i + 1,
    values: values.map((v) => v.replace(/^'(?=[=+\-@\t\r])/, "")),
  }))
}

async function readExcel(buffer: ArrayBuffer) {
  // Inspect the ZIP directory before expanding a workbook. Don't unpack any entries here.
  let bytes = 0,
    files = 0
  unzipSync(new Uint8Array(buffer), {
    filter: (entry) => {
      bytes += entry.originalSize
      if (++files > 250 || bytes > 8 * 1024 * 1024)
        throw new SheetError("This workbook is too large. Copy just the data into a new file.")
      return false
    },
  })
  const { default: Excel } = await import("exceljs")
  const book = new Excel.Workbook()
  await book.xlsx.load(buffer, {
    ignoreNodes: [
      "drawing",
      "picture",
      "hyperlinks",
      "dataValidations",
      "conditionalFormatting",
      "extLst",
      "mergeCells",
    ],
  })
  if (book.worksheets.length !== 1)
    throw new SheetError("Save just the worksheet you want to import in a separate workbook.")
  const sheet = book.worksheets[0]!
  const rows: ImportRow[] = []
  const width = sheet.getRow(1).cellCount
  if (width > maxColumns || sheet.rowCount > maxRows + 1)
    throw new SheetError("Use up to 250 rows and only the template columns.")
  sheet.eachRow((row, line) => {
    if (row.cellCount > width)
      throw new SheetError("Row " + line + " has data outside the column headings.")
    const values = Array.from({ length: width }, (_, i) => {
      const cell = row.getCell(i + 1),
        value = cell.value
      if (value == null) return ""
      if (typeof value === "string" || typeof value === "number") return String(value)
      if (typeof value === "object" && "richText" in value)
        return value.richText.map((t) => t.text).join("")
      if (typeof value === "object" && "hyperlink" in value) return value.text
      throw new SheetError(
        "Use plain text or numbers in " + cell.address + ". Remove formulas, dates and errors.",
      )
    })
    rows.push({ line, values })
  })
  return rows
}

/** Workbook bytes stay in this browser. Only bounded, plain cells reach the action. */
export async function readSpreadsheet(file: File): Promise<ImportRow[]> {
  if (file.size > maxBytes) throw new SheetError("Choose a file under 512 KB.")
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new SheetError("Choose a CSV or Excel (.xlsx) file.")
  try {
    const data = await file.arrayBuffer()
    const raw = /\.csv$/i.test(file.name)
      ? readCsv(new TextDecoder("utf-8", { fatal: true }).decode(data))
      : await readExcel(data)
    const rows = raw.filter((row) => row.values.some((v) => v.trim()))
    if (rows.length < 2) throw new SheetError("Include a header and at least one record.")
    if (raw.length > maxRows + 1 || new Blob([JSON.stringify(rows)]).size > maxBytes - 200)
      throw new SheetError("Use up to 250 rows. Split larger files into smaller batches.")
    return rows
  } catch (e) {
    if (e instanceof SheetError) throw e
    throw new SheetError(
      "This file couldn’t be read. Save it as UTF-8 CSV or an unprotected Excel workbook.",
    )
  }
}
