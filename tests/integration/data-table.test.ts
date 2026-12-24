import { planModules } from "@templates/core/modules"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { auditLog } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createEmployee, directory } from "@templates/hr"
import {
  createLocation,
  createProduct,
  listMovements,
  listProducts,
  movementsCsv,
  receiveStock,
} from "@templates/inventory"
import { createSupplier, listSuppliers } from "@templates/purchasing"
import { and, eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { GET } from "@/app/(app)/customers/export/route"
import { changeProductStatusesAction } from "@/app/actions/inventory"
import { calculatedPage, tableParams } from "@/lib/table"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn(), flushEvents: vi.fn() }))

async function setup() {
  const user = await newOrgOwner("River")
  const ctx = { orgId: user.orgId, user }
  await setFeatures(ctx, { modules: planModules(["inventory", "purchasing", "crm"]).modules })
  return ctx
}
const item = { sku: "A", name: "Coffee", price: "4", unit: "box", currency: "USD" as const }

it("orders before pagination, keeps stable ties, and ignores unknown sort fields", async () => {
  const ctx = await setup()
  for (let i = 0; i < 27; i++)
    await createProduct(ctx, { ...item, sku: "A-" + i, price: i === 26 ? "14" : "4" })
  const first = await listProducts(ctx, { sort: "-price" })
  const second = await listProducts(ctx, { sort: "-price", page: 2 })
  expect(first.rows[0]?.sku).toBe("A-26")
  expect(second.rows).toHaveLength(2)
  expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(27)
  expect((await listProducts(ctx, { sort: "constructor" })).rows).toEqual(
    (await listProducts(ctx)).rows,
  )
})

it("authorizes the whole selection again and never partially archives stale or foreign rows", async () => {
  const ctx = await setup(),
    other = await setup()
  const staff = await addMember(ctx.user, "member")
  const a = await createProduct(ctx, item),
    b = await createProduct(ctx, { ...item, sku: "B" }),
    foreign = await createProduct(other, item)
  const change = (ids: string[], archived = true) =>
    changeProductStatusesAction(ctx.orgId, archived, ids)
  staff.client.asCurrentRequest()
  expect((await change([a.id])).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await changeProductStatusesAction(other.orgId, true, [a.id])).ok).toBe(false)
  for (const ids of [
    [],
    [a.id, a.id],
    ["invalid"],
    [b.id, foreign.id],
    Array.from({ length: 26 }, () => crypto.randomUUID()),
  ]) {
    expect((await change(ids)).ok).toBe(false)
  }
  expect((await listProducts(ctx)).total).toBe(2)
  expect((await change([a.id])).ok).toBe(true)
  expect((await change([a.id, b.id])).ok).toBe(false)
  expect((await listProducts(ctx)).rows.map((p) => p.id)).toEqual([b.id])
  expect((await change([b.id])).ok).toBe(true)
  expect((await change([a.id, b.id], false)).ok).toBe(true)
  const logs = await db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.orgId, ctx.orgId), eq(auditLog.action, "product.restored")))
  expect(logs.map((l) => l.targetId).sort()).toEqual([a.id, b.id].sort())
  await setFeatures(ctx, { modules: planModules(["crm"]).modules })
  expect((await change([a.id, b.id])).ok).toBe(false)
  expect((await listProducts(ctx)).total).toBe(2)
})

it("limits CSV selection to the authorized business and filter, never falling back on invalid ids", async () => {
  const ctx = await setup(),
    other = await setup()
  const lead = { kind: "company", status: "lead", name: "River Cafe" } as const
  const a = await createCustomer(ctx, lead),
    b = await createCustomer(ctx, { ...lead, name: "Bridge" }),
    c = await createCustomer(other, { ...lead, name: "River South" })
  await createCustomer(ctx, { ...lead, name: "River House" })
  ctx.user.client.asCurrentRequest()
  const download = (ids: string) =>
    GET(new Request("http://localhost/customers/export?q=River&ids=" + ids))
  expect((await download("bad")).status).toBe(400)
  expect((await download("")).status).toBe(400)
  const csv = await (await download([a.id, b.id, c.id].join(","))).text()
  expect(csv).toContain(lead.name)
  expect(csv).not.toMatch(/Bridge|River South|River House/)
})

it("counts filtered rows before slicing and leaves non-table picker calls intact", async () => {
  const ctx = await setup()
  const make = (name: string, paymentTermsDays: number) =>
    createSupplier(ctx, { name, currency: "USD", paymentTermsDays, leadTimeDays: 5 })
  await make("Plain", 1)
  for (let i = 0; i < 26; i++) await make("Vendor 10% " + i, i + 1)
  const rows = await listSuppliers(ctx.orgId, { table: { page: 2, q: "10%", sort: "-terms" } })
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ matching: 26, paymentTermsDays: 1 })
  expect(await listSuppliers(ctx.orgId)).toHaveLength(27)
  expect(await listSuppliers(ctx.orgId, { table: { page: 1, q: "_" } })).toHaveLength(0)
})

it("sorts whole calculated lists without mutating the caller's totals or rows", () => {
  const source = Array.from({ length: 30 }, (_, i) => i)
  const result = calculatedPage(
    source,
    tableParams({ page: "2", sort: "-value", q: "Box" }),
    (i) => (i ? "BOX" : "Bag"),
    { value: (n) => n },
  )
  expect(result.rows).toEqual([4, 3, 2, 1])
  expect(result.pagination.total).toBe(29)
  expect(source[0]).toBe(0)
})

it("uses the same stock search in the rows, count and CSV", async () => {
  const ctx = await setup()
  const location = await createLocation(ctx, { name: "Warehouse" })
  const a = await createProduct(ctx, item),
    b = await createProduct(ctx, { ...item, name: "Cocoa", sku: "B" })
  for (const id of [a.id, b.id])
    await receiveStock(ctx, id, { locationId: location.id, quantity: "1" })
  const filter = { q: "Coffee", sort: "-product" }
  const page = await listMovements(ctx, filter)
  expect(page.total).toBe(1)
  expect(page.rows.map((row) => row.productId)).toEqual([a.id])
  const csv = await movementsCsv(ctx, filter)
  expect(csv).toContain("Coffee")
  expect(csv).not.toContain("Cocoa")
})

it("keeps the staff directory public fields only, even with a private sort key", async () => {
  const ctx = await setup()
  const details = { employmentType: "full_time" as const, startDate: "2025-03-01" }
  const lead = await createEmployee(ctx, { ...details, name: "Zoe Cruz" })
  await createEmployee(ctx, { ...details, name: "Ana Reyes", managerId: lead.id })
  const { rows } = await directory(ctx, {}, { page: 1, sort: "-manager" })
  expect(rows.map((row) => row.name)).toEqual(["Ana Reyes", "Zoe Cruz"])
  expect(rows[0]?.matching).toBe(2)
  expect(rows[0]).not.toHaveProperty("managerName")
  expect(rows[0]).not.toHaveProperty("employmentType")
  expect(rows[0]).not.toHaveProperty("linked")
})
