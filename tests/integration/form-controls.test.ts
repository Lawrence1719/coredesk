import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { planModules } from "@templates/core/modules"
import { setFeatures } from "@templates/features"
import { expect, it, vi } from "vitest"
import { saveProductAction } from "@/app/actions/inventory"
import { validation } from "@/components/use-module-action"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))

it("keeps field and line messages separate from a general failure", () => {
  const fieldErrors = { name: "Enter a name.", "lines.1.quantity": "Enter a quantity." }
  expect(validation({ ok: false, error: "Invalid input", fieldErrors })).toEqual({
    errors: fieldErrors,
    formError: null,
  })
  expect(validation({ ok: false, error: "Not available", fieldErrors: { name: " " } })).toEqual({
    errors: {},
    formError: "Not available",
  })
  expect(validation({ ok: false, error: "Try again." })).toEqual({
    errors: {},
    formError: "Try again.",
  })
})

it("clears validation on reset, successful saves and review handoff", () => {
  for (const result of [
    null,
    { ok: true } as const,
    { ok: true, pendingReview: "request-1" } as const,
  ]) {
    expect(validation(result)).toEqual({ formError: null, errors: {} })
  }
})

it("routes real validation failures to the right controls and permission failures to the form", async () => {
  const owner = await newOrgOwner("Corner store")
  const staff = await addMember(owner, "member")
  await setFeatures(
    { orgId: owner.orgId, user: owner },
    { modules: planModules(["inventory"]).modules },
  )
  const product = {
    sku: "invalid sku",
    name: "",
    unit: "pcs",
    currency: "USD" as const,
    price: "5",
  }
  owner.client.asCurrentRequest()
  const result = validation(await saveProductAction(null, product, owner.orgId))
  expect(result.formError).toBeNull()
  expect(result.errors).toMatchObject({ name: expect.any(String), sku: expect.any(String) })
  staff.client.asCurrentRequest()
  const denied = validation(await saveProductAction(null, product, owner.orgId))
  expect(denied.errors).toEqual({})
  expect(denied.formError).toMatch(/permission/)
})

it("keeps client record writes on the shared form and button contract", () => {
  const dir = fileURLToPath(new URL("../../apps/starter/src/components/", import.meta.url))
  const bypasses: string[] = []
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
    const source = readFileSync(join(dir, file), "utf8")
    for (const [form] of source.matchAll(/<form\b[\s\S]*?<\/form>/g)) {
      // URL-only search and filters don't submit a business record.
      if (!/role="search"|router\.push\(|method="get"/.test(form)) bypasses.push(file)
    }
    for (const [form] of source.matchAll(/<ActionForm\b[\s\S]*?<\/ActionForm>/g)) {
      if (/<Button\b[^>]*type="submit"/.test(form)) bypasses.push(file)
    }
  }
  expect(bypasses).toEqual([])
})
