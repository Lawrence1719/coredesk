import { contactAccess, directory, roles } from "@/lib/contacts"
import { exportSelection, spreadsheetResponse } from "@/lib/spreadsheet-export"
export async function GET(req: Request) {
  const a = await contactAccess()
  if (!a.customers && !a.suppliers) return new Response("Forbidden", { status: 403 })
  const params = new URL(req.url).searchParams
  const selected = exportSelection(params)
  if (!selected.success) return new Response("Invalid selection", { status: 400 })
  const { rows } = await directory(
    a,
    "directory",
    Object.fromEntries(params),
    selected.data ?? true,
  )
  return spreadsheetResponse(req, "contact-directory", [
    ["Contact code", "Name", "Type", "Role", "Email", "Phone", "Original records"],
    ...rows.map((r) => [r.code, r.name, r.kind, roles(r), r.email, r.phone, r.originals]),
  ])
}
