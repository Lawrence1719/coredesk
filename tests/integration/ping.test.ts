import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import { GET } from "@/app/api/ping/route"

it("answers a heartbeat with an empty, uncacheable 204", async () => {
  const response = await GET()
  expect(response.status).toBe(204)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(await response.text()).toBe("")
})

it("keeps the heartbeat independent of database and authentication modules", () => {
  const route = new URL("../../apps/starter/src/app/api/ping/route.ts", import.meta.url)
  expect(readFileSync(route, "utf8")).not.toMatch(/\b(?:import|require)\b/)
})
