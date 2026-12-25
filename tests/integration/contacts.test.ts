import { readFileSync } from "node:fs"
import { addContact, createCustomer, getCustomer, logActivity } from "@templates/crm"
import { db } from "@templates/db"
import { auditLog, customer } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createDraft, recordPayment, sendInvoice } from "@templates/invoicing"
import { createBill, payBill, submitBill } from "@templates/payables"
import { createSupplier, setSupplierRole } from "@templates/purchasing"
import { eq } from "drizzle-orm"
import { expect, it } from "vitest"
import { GET } from "@/app/(app)/contacts/export/route"
import { addCustomerRole, changeContactLink } from "@/app/actions/contacts"
import { contactAccess, contactProfile, directory, overview } from "@/lib/contacts"
import { addMember, newOrgOwner } from "../setup/client"

it("guards contact links in SQL", async () => {
  const c = await db.$client.reserve()
  try {
    await c.unsafe(readFileSync(new URL("../sql/contacts.sql", import.meta.url), "utf8")).simple()
  } finally {
    await c`rollback`
    c.release()
  }
})
async function setup() {
  const user = await newOrgOwner()
  const ctx = { orgId: user.orgId, user }
  const company = await createCustomer(ctx, {
    kind: "company",
    name: "Northstar",
    status: "active",
    email: "shop@example.test",
    tags: "trade",
    address: "18 Store Road",
  })
  await setSupplierRole(ctx, company.id, true)
  await addContact(ctx, company.id, { name: "Ari Tan", salutation: "Dr", title: "Buyer" })
  const supplier = await createSupplier(ctx, {
    name: "West goods",
    currency: "USD",
    email: "shop@example.test",
  })
  user.client.asCurrentRequest()
  return { ctx, company, supplier }
}
it("shows one shared identity, named people, tags and legacy addresses without crossing tenants", async () => {
  const other = await setup()
  const { company } = await setup()
  const a = await contactAccess()
  expect(await overview(a)).toMatchObject({
    total: 2,
    customers: 1,
    suppliers: 2,
    people: 1,
    addresses: 1,
  })
  expect((await directory(a, "all", { q: "Ari Tan" })).rows).toMatchObject([
    { id: company.id, buyer: true, vendor: true },
  ])
  expect((await directory(a, "people", {})).rows[0]?.name).toBe("Dr Ari Tan")
  expect((await directory(a, "addresses", { q: "Store Road" })).rows).toHaveLength(1)
  expect((await directory(a, "all", { tag: "trade" })).rows).toHaveLength(1)
  expect(await contactProfile(a, other.company.id)).toBeNull()
  const response = await GET(new Request("http://localhost/contacts/export?q=West"))
  const csv = await response.text()
  expect(csv).toContain("West goods")
  expect(csv).not.toContain("Northstar")
})
it("rechecks module availability for search, drill-down, notes and exports", async () => {
  const { ctx, company, supplier } = await setup()
  await logActivity(ctx, company.id, { kind: "note", body: "Private sales note" })
  await setFeatures(ctx, { modules: { crm: false } })
  ctx.user.client.asCurrentRequest()
  const a = await contactAccess()
  expect((await directory(a, "all", { q: "Ari Tan" })).rows).toHaveLength(0)
  expect(JSON.stringify(await contactProfile(a, company.id))).not.toMatch(
    /Private sales note|Ari Tan|trade/,
  )
  await setFeatures(ctx, { modules: { crm: true, purchasing: false } })
  ctx.user.client.asCurrentRequest()
  const b = await contactAccess()
  expect(await contactProfile(b, supplier.id)).toBeNull()
  expect((await directory(b, "duplicates", {})).rows).toHaveLength(0)
  await setFeatures(ctx, { modules: { crm: false } })
  ctx.user.client.asCurrentRequest()
  expect((await GET(new Request("http://localhost/contacts/export"))).status).toBe(403)
})
it("requires owner confirmation on current matching originals and reverses without changing source IDs", async () => {
  const { ctx, company, supplier } = await setup()
  const staff = await addMember(ctx.user, "admin")
  const a = await contactAccess()
  const [pair] = (await directory(a, "duplicates", {})).rows
  expect(pair?.reason).toBe("Email")
  const input = {
    op: "merge",
    sourceId: pair!.id,
    primaryId: pair!.matchId,
    sourceVersion: pair!.version,
    primaryVersion: pair!.matchVersion,
  }
  staff.client.asCurrentRequest()
  expect((await changeContactLink(ctx.orgId, input)).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await changeContactLink(supplier.id, input)).ok).toBe(false)
  expect((await changeContactLink(ctx.orgId, { ...input, sourceVersion: "stale" })).ok).toBe(false)
  expect((await changeContactLink(ctx.orgId, input)).ok).toBe(true)
  expect((await changeContactLink(ctx.orgId, input)).ok).toBe(false)
  expect((await directory(a, "all", {})).rows).toHaveLength(1)
  expect((await directory(a, "duplicates", {})).rows).toHaveLength(0)
  const profile = await contactProfile(a, company.id)
  expect(profile?.records).toHaveLength(2)
  expect(await db.select().from(customer).where(eq(customer.orgId, ctx.orgId))).toHaveLength(2)
  expect((await changeContactLink(ctx.orgId, { ...input, op: "separate" })).ok).toBe(true)
  expect((await directory(a, "all", {})).rows).toHaveLength(2)
  expect(
    (await db.select().from(auditLog).where(eq(auditLog.orgId, ctx.orgId))).filter((l) =>
      l.action.startsWith("directory."),
    ),
  ).toHaveLength(2)
})

it("promotes a supplier in place only with both teams' access and keeps its contact code", async () => {
  const { ctx, supplier } = await setup()
  const staff = await addMember(ctx.user, "member")
  await expect(getCustomer(ctx, supplier.id)).rejects.toThrow()
  const [before] = await db.select().from(customer).where(eq(customer.id, supplier.id))
  staff.client.asCurrentRequest()
  expect((await addCustomerRole(ctx.orgId, supplier.id)).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await addCustomerRole(ctx.orgId, supplier.id)).ok).toBe(true)
  expect((await addCustomerRole(ctx.orgId, supplier.id)).ok).toBe(false)
  const [after] = await db.select().from(customer).where(eq(customer.id, supplier.id))
  expect((await getCustomer(ctx, supplier.id)).customer.id).toBe(supplier.id)
  expect(after).toMatchObject({
    isCustomer: true,
    isSupplier: true,
    businessRef: before?.businessRef,
  })
  expect((await directory(await contactAccess(), "customers", {})).total).toBe(2)
})

it("keeps receivables and payables separate and hides them when their modules are disabled", async () => {
  const { ctx, company } = await setup()
  const invoice = await createDraft(ctx, "invoice", {
    customerId: company.id,
    issueDate: "2026-11-01",
    dueOn: "2026-12-01",
    currency: "USD",
    lines: [{ description: "Delivery", quantity: "1", unitPrice: "150" }],
  })
  await sendInvoice(ctx, invoice.id)
  await recordPayment(ctx, invoice.id, { amount: "40", paidOn: "2026-11-02", method: "cash" })
  const bill = await createBill(ctx, {
    supplierId: company.id,
    supplierRef: "P1",
    billDate: "2026-11-04",
    currency: "PHP",
    lines: [{ description: "Paper", quantity: "1", unitCost: "25" }],
  })
  await submitBill(ctx, bill.id)
  await payBill(ctx, bill.id, { amount: "5", paidOn: "2026-11-05", method: "bank_transfer" })
  const profile = await contactProfile(await contactAccess(), company.id)
  expect(profile?.due.map((r) => Number(r.cents))).toEqual([11000])
  expect(profile?.owed).toEqual([{ currency: "PHP", cents: 2000 }])
  expect(profile?.timeline.some((t) => t.href === "/invoices/" + invoice.id)).toBe(true)
  await setFeatures(ctx, { modules: { invoicing: false, payables: false } })
  ctx.user.client.asCurrentRequest()
  const limited = await contactProfile(await contactAccess(), company.id)
  expect(limited?.due).toEqual([])
  expect(limited?.owed).toEqual([])
  expect(limited?.timeline.some((t) => t.href.startsWith("/invoices/"))).toBe(false)
})

it("keeps the visible customer separate when Buying hides a linked primary", async () => {
  const { ctx, company, supplier } = await setup()
  const a = await contactAccess()
  const pair = (await directory(a, "duplicates", {})).rows[0]!
  const input = {
    op: "merge",
    sourceId: company.id,
    primaryId: supplier.id,
    sourceVersion: pair.id === company.id ? pair.version : pair.matchVersion,
    primaryVersion: pair.id === supplier.id ? pair.version : pair.matchVersion,
  }
  const results = await Promise.all([
    changeContactLink(ctx.orgId, input),
    changeContactLink(ctx.orgId, input),
  ])
  expect(results.filter((r) => r.ok)).toHaveLength(1)
  await setFeatures(ctx, { modules: { purchasing: false } })
  ctx.user.client.asCurrentRequest()
  const limited = await contactAccess()
  expect((await directory(limited, "all", {})).rows).toMatchObject([
    { name: company.name, originals: 1, vendor: false },
  ])
  expect((await directory(limited, "all", { q: supplier.name })).total).toBe(0)
  expect(await contactProfile(limited, supplier.id)).toBeNull()
  expect((await contactProfile(limited, company.id))?.records).toHaveLength(1)
  expect((await changeContactLink(ctx.orgId, { ...input, op: "separate" })).ok).toBe(false)
})
