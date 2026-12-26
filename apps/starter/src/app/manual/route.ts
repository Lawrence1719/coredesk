import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { requireUser } from "@templates/auth/guards"

// Serve the same chapters as the offline edition. Keep the rest of docs/ private.
// The Next config traces the published assets explicitly, not the entire docs tree.
const docs = join(/* turbopackIgnore: true */ process.cwd(), "../../docs")
function send(body: BodyInit, type: string) {
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  })
}

export async function GET(request: Request) {
  await requireUser()
  const asset = new URL(request.url).searchParams.get("asset")
  if (asset === "manual.css" || asset === "manual.js") {
    const type = asset === "manual.css" ? "text/css" : "text/javascript"
    return send(
      await readFile(/* turbopackIgnore: true */ join(docs, "manual", asset), "utf8"),
      type + "; charset=utf-8",
    )
  }

  const html = await readFile(/* turbopackIgnore: true */ join(docs, "manual/index.html"), "utf8")
  if (asset !== null) {
    // Only screenshots actually referenced in the manual, never an arbitrary file.
    if (!/^[\w-]+\.png$/.test(asset) || !html.includes('src="../design/desk/' + asset + '"')) {
      return new Response(null, { status: 404 })
    }
    return send(
      new Uint8Array(await readFile(/* turbopackIgnore: true */ join(docs, "design/desk", asset))),
      "image/png",
    )
  }
  return send(
    html
      .replace('href="manual.css"', 'href="/manual?asset=manual.css"')
      .replace('src="manual.js"', 'src="/manual?asset=manual.js"')
      .replaceAll("../design/desk/", "/manual?asset="),
    "text/html; charset=utf-8",
  )
}
