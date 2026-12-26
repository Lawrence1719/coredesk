import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it, vi } from "vitest"
import { guides, manualGuide } from "@/config/manual"
import { nav } from "@/config/nav"
import { newOrgOwner } from "../setup/client"
import { requestHeaders } from "../setup/request-context"

const source = readFileSync(new URL("../../docs/manual/index.html", import.meta.url), "utf8")

it("links every workspace page to an existing manual chapter", () => {
  const chapters = new Set(Array.from(source.matchAll(/<article id="([^"]+)"/g), (m) => m[1]))
  for (const [id] of Object.values(guides)) expect(chapters.has(id), id).toBe(true)
  for (const group of nav)
    for (const { href } of group.items) expect(manualGuide(href), href).toBeDefined()
  expect(chapters.has("start") && chapters.has("support")).toBe(true)
})

it("uses the closest page guide and never puts record IDs into help links", () => {
  expect(manualGuide("/pos/catalog/123")?.[0]).toBe("catalog")
  expect(manualGuide("/pos/till/123")?.[0]).toBe("till")
  expect(manualGuide("/settings/roles/manager")?.[0]).toBe("roles")
  expect(manualGuide("/settings/maintenance")?.[0]).toBe("maintenance")
  expect(manualGuide("/contacts/record/123")?.[0]).toBe("contacts")
  expect(manualGuide("/contacts-other")).toBeUndefined()
  expect(manualGuide("/constructor")).toBeUndefined()
})

it("requires sign-in for the manual and serves only published assets", async () => {
  // Next runs in the starter directory, while Vitest starts in tests/.
  const cwd = vi
    .spyOn(process, "cwd")
    .mockReturnValue(fileURLToPath(new URL("../../apps/starter/", import.meta.url)))
  const { GET } = await import("@/app/manual/route").finally(() => cwd.mockRestore())
  const visit = (asset?: string) =>
    GET(
      new Request(
        "http://localhost:3000/manual" + (asset ? "?asset=" + encodeURIComponent(asset) : ""),
      ),
    )
  requestHeaders.current = new Headers()
  await expect(visit()).rejects.toThrow("NEXT_REDIRECT")
  await expect(visit("manual.js")).rejects.toThrow("NEXT_REDIRECT")
  const user = await newOrgOwner()
  user.client.asCurrentRequest()
  const response = await visit()
  expect(response.headers.get("Cache-Control")).toContain("private")
  const html = await response.text()
  expect(html).toContain('href="/manual?asset=manual.css"')
  expect(html).toContain('src="/manual?asset=manual.js"')
  expect(html).not.toContain("../design/desk/")
  expect((await visit("manual.css")).headers.get("Content-Type")).toContain("text/css")
  expect((await visit("manual.js")).headers.get("Content-Type")).toContain("text/javascript")
  expect((await visit("manual-help.png")).headers.get("Content-Type")).toBe("image/png")
  for (const path of ["../README.md", "unused.png", "../design/desk/manual-help.png", "pack.mjs"]) {
    expect((await visit(path)).status).toBe(404)
  }
})
