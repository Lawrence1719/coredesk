import { AuthError, getSession } from "@templates/auth/guards"
import { searchInput, searchRecords } from "@/lib/global-search"

const headers = { "Cache-Control": "private, no-store" }
// POST avoids saving customer names and receipt numbers in request URLs.
export async function POST(request: Request) {
  const session = await getSession()
  if (!session?.session.activeOrganizationId)
    return Response.json({ error: "Sign in again." }, { status: 401, headers })
  const parsed = searchInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "Invalid search." }, { status: 400, headers })
  try {
    return Response.json(await searchRecords(parsed.data), { headers })
  } catch (e) {
    if (e instanceof AuthError)
      return Response.json({ error: e.message }, { status: e.status, headers })
    throw e
  }
}
