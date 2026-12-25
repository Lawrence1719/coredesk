import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { createCatalogItem } from "@templates/catalog"
import { MODULES, planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { customer, employee, expense, file, invoice, member, task } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createProduct } from "@templates/inventory"
import { checkout, openShift, saveRegister } from "@templates/pos"
import { and, eq } from "drizzle-orm"
import { expect, it } from "vitest"
import { searchRecords } from "@/lib/global-search"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

async function membership(orgId: string, userId: string) {
  const [m] = await db
    .select()
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, userId)))
  return m!.id
}

it("ranks exact identifiers, searches literal punctuation and pages without leaking other businesses", async () => {
  const user = await newOrgOwner("Store")
  const orgId = user.orgId,
    ctx = { orgId, user }
  const other = await newOrgOwner("Elsewhere")
  const memberId = await membership(orgId, user.id)
  await setFeatures(ctx, {
    modules: planModules(["crm", "inventory", "invoicing", "tasks", "files"]).modules,
  })
  const item = await createProduct(ctx, {
    name: "House blend",
    sku: "BEAN",
    barcode: "2012345678",
    unit: "bag",
    price: "5",
    currency: "USD",
  })
  const [c] = await db
    .insert(customer)
    .values([
      { orgId, name: "Bean Roasters", email: "beans@example.test" },
      { orgId: other.orgId, name: "Bean Other" },
      { orgId, name: "Bean Supplier", isCustomer: false, isSupplier: true },
    ])
    .returning()
  await db.insert(invoice).values({
    orgId,
    kind: "invoice",
    customerId: c!.id,
    issueDate: "2026-01-01",
    currency: "USD",
    number: "INV-909",
    publicToken: "private-token",
  })
  await db.insert(file).values({
    orgId,
    name: "Bean 50%_report.pdf",
    mimeType: "application/pdf",
    size: 47,
    sha256: "sensitive-hash",
    storageKey: randomUUID(),
  })
  await db
    .insert(task)
    .values(Array.from({ length: 24 }, (_, i) => ({ orgId, title: "Prepare bean " + i })))
  user.client.asCurrentRequest()
  const find = (q: string, page = 1, category = "All") =>
    searchRecords({ memberId, q, page, category })
  const result = await find("  bEaN  ")
  expect((await find("con-000001")).items).toMatchObject([
    { href: "/customers/" + c!.id, detail: expect.stringContaining("CON-000001") },
  ])
  expect(result.items[0]).toMatchObject({ href: "/inventory/" + item.id, title: "House blend" })
  expect(result.more).toBe(true)
  const all = [...result.items, ...(await find("bean", 2)).items, ...(await find("bean", 3)).items]
  expect(new Set(all.map((i) => i.href)).size).toBe(28)
  expect(all.map((i) => i.title)).not.toContain("Bean Other")
  expect(all.map((i) => i.title)).not.toContain("Bean Supplier")
  expect((await find("2012345678")).items[0]?.title).toBe("House blend")
  expect((await find("50%_")).items).toHaveLength(1)
  expect(JSON.stringify(await find("50%_"))).not.toContain("sensitive-hash")
  expect((await find("INV-909")).items[0]?.href).toMatch(/^\/invoices\//)
  expect((await find("private-token")).items).toEqual([])
  expect((await find("bean", 1, "People")).items.map((i) => i.title)).toEqual(["Bean Roasters"])
  expect((await find("Roasters", 1, "Documents")).items[0]?.title).toBe("INV-909")
  await setFeatures(ctx, { modules: { inventory: false, crm: false } })
  expect((await find("Roasters")).items).toEqual([])
  expect((await find("INV-909")).items[0]?.detail).toBe("2026-01-01")
  expect((await find("2012345678")).items).toEqual([])
  await expect(find(" ")).rejects.toThrow()
  await expect(find("word", -1)).rejects.toThrow()
  await expect(find("word", 1, "fake")).rejects.toThrow()
  await expect(
    searchRecords({ memberId: await membership(other.orgId, other.id), q: "Bean" }),
  ).rejects.toThrow()
})

it("uses active directory entries and own expenses for staff, not HR details, private fields or other claims", async () => {
  const user = await newOrgOwner("Studio")
  const orgId = user.orgId,
    ctx = { orgId, user }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, { modules: planModules(["hr", "expenses"]).modules })
  await db.insert(employee).values([
    {
      orgId,
      name: "Pat Garcia",
      jobTitle: "Designer",
      privateNotes: "Classified",
      startDate: "2024-01-01",
      employmentType: "full_time",
    },
    {
      orgId,
      name: "Pat Cruz",
      status: "left",
      endDate: "2025-01-01",
      startDate: "2024-01-01",
      employmentType: "full_time",
    },
  ])
  await db.insert(expense).values(
    [user, staff].map((u) => ({
      orgId,
      category: "Travel",
      description: "Train fare " + u.name,
      spentOn: "2026-08-04",
      amountCents: 4200,
      currency: "USD",
      paidVia: "card" as const,
      submittedBy: u.id,
    })),
  )
  staff.client.asCurrentRequest()
  const memberId = await membership(orgId, staff.id)
  const find = (q: string) => searchRecords({ memberId, q })
  expect((await find("Pat")).items.map((i) => i.href)).toEqual(["/hr?q=Pat%20Garcia"])
  expect((await find("Classified")).items).toEqual([])
  expect((await find("Train fare")).items.map((i) => i.title)).toEqual(["Train fare " + staff.name])
  user.client.asCurrentRequest()
  const mine = await membership(orgId, user.id)
  const full = await searchRecords({ memberId: mine, q: "Pat" })
  expect(full.items).toHaveLength(2)
  expect(full.items.every((i) => i.href.startsWith("/hr/employees/"))).toBe(true)
  expect(JSON.stringify(full)).not.toContain("Classified")
  expect((await searchRecords({ memberId: mine, q: "Train fare" })).items).toHaveLength(2)
})

it("supports POS alone and filters receipts before ranking, including after revocation", async () => {
  const user = await newOrgOwner("Shop")
  const orgId = user.orgId,
    ctx = { orgId, user }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, { modules: planModules(["pos"]).modules, business: { currency: "USD" } })
  const item = await createCatalogItem(ctx, {
    name: "Fitting",
    kind: "service",
    unit: "hour",
    currency: "USD",
    sku: "FIT",
    price: "10",
  })
  async function sale(name: string) {
    const reg = await saveRegister(ctx, null, { name })
    await openShift(ctx, reg.id, { openingFloat: "0" })
    const { sale } = await checkout(ctx, {
      registerId: reg.id,
      clientKey: randomUUID(),
      lines: [{ catalogItemId: item.id, quantity: "1" }],
      payments: [{ tender: "cash", amount: "10" }],
    })
    return { reg, sale }
  }
  const a = await sale("North")
  const b = await sale("South")
  const memberId = await membership(orgId, staff.id)
  await changeAccess(ctx, {
    type: "profile",
    id: memberId,
    revision: 0,
    grants: [{ kind: "register", target: a.reg.id, rights: JOBS.Cashier! }],
  })
  staff.client.asCurrentRequest()
  const find = (q: string) => searchRecords({ memberId, q })
  expect((await find("Fit")).items[0]?.href).toBe("/pos/catalog/" + item.id)
  expect((await find(a.sale.number)).items[0]?.href).toBe("/pos/sales/" + a.sale.id)
  expect((await find(b.sale.number)).items).toEqual([])
  await changeAccess(ctx, { type: "profile", id: memberId, revision: 1, grants: [] })
  expect((await find(a.sale.number)).items).toEqual([])
  expect((await find("Fit")).items).toEqual([])
})

it("runs the full authorized registry and rejects a stale business, invalid fields and unauthenticated requests", async () => {
  const { POST } = await import("@/app/api/search/route")
  const { MODULES } = await import("@templates/core/modules")
  const { TestClient } = await import("../setup/client")
  const user = await newOrgOwner("First")
  const orgId = user.orgId
  await setFeatures({ orgId, user }, { modules: planModules(MODULES).modules })
  const memberId = await membership(orgId, user.id)
  const body = { memberId, q: "Sample" }
  const request = (data: unknown) =>
    POST(new Request("http://localhost/api/search", { method: "POST", body: JSON.stringify(data) }))
  user.client.asCurrentRequest()
  const res = await request(body)
  expect(res.status).toBe(200)
  expect(res.headers.get("Cache-Control")).toContain("no-store")
  expect(await res.json()).toEqual({ items: [], more: false })
  expect((await request({ ...body, userId: user.id })).status).toBe(400)
  expect((await request({ ...body, q: "A".repeat(101) })).status).toBe(400)
  const org = await user.client.call("/organization/create", {
    name: "Second",
    slug: "org-" + randomUUID(),
  })
  await user.client.call("/organization/set-active", { organizationId: org.data.id })
  user.client.asCurrentRequest()
  expect((await request(body)).status).toBe(403)
  new TestClient().asCurrentRequest()
  expect((await request(body)).status).toBe(401)
})

it("finds new references in the full desk and respects disabled modules", async () => {
  const user = await newOrgOwner("All modules")
  const orgId = user.orgId
  user.client.asCurrentRequest()
  const memberId = await membership(orgId, user.id)
  await setFeatures({ user, orgId }, { modules: planModules(MODULES).modules })
  const [row] = await db.insert(task).values({ orgId, title: "Open store" }).returning()
  expect((await searchRecords({ memberId, q: "tsk-000001" })).items).toMatchObject([
    { title: "Open store", href: "/tasks/" + row!.id, detail: "TSK-000001" },
  ])
  await setFeatures({ user, orgId }, { modules: planModules(["inventory"]).modules })
  expect((await searchRecords({ memberId, q: "tsk-000001" })).items).toEqual([])
})
