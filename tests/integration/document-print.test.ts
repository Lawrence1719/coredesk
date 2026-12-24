import { randomUUID } from "node:crypto"
import { createCatalogItem } from "@templates/catalog"
import { planModules } from "@templates/core/modules"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { member } from "@templates/db/schema"
import { parsePatch, setFeatures } from "@templates/features"
import { createDraft, sendInvoice, updateSettings, voidInvoice } from "@templates/invoicing"
import { checkout, openShift, saveRegister } from "@templates/pos"
import { and, eq } from "drizzle-orm"
import { expect, it } from "vitest"
import { documentFilename } from "@/lib/documents"
import { printRecord, sharedInvoice } from "@/lib/print-record"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

it("prints only the issuing business's customer-facing fields, including after a business switch", async () => {
  const user = await newOrgOwner("Issuer")
  const ctx = { orgId: user.orgId, user }
  await setFeatures(ctx, {
    documents: { name: "Storefront", footer: "Call us", accent: "#005533" },
  })
  await updateSettings(ctx, {
    invoicePrefix: "INV-",
    quotePrefix: "Q-",
    nextInvoiceNumber: 1,
    nextQuoteNumber: 1,
    defaultDueDays: 14,
    defaultTaxRate: "12",
    defaultCurrency: "PHP",
    paymentInstructions: "Pay by transfer",
  })
  const customer = await createCustomer(ctx, { name: "Client", kind: "company", status: "active" })
  const draft = await createDraft(ctx, "invoice", {
    customerId: customer.id,
    issueDate: "2026-01-01",
    currency: "PHP",
    lines: [{ description: "Installation", quantity: "2.5", unitPrice: "100", taxRate: "12" }],
  })
  user.client.asCurrentRequest()
  expect(await printRecord("invoice", draft.id)).toMatchObject({
    status: "Draft",
    notes: [],
    notice: expect.stringContaining("Draft"),
  })
  expect(await sharedInvoice(draft.id)).toBeNull()
  const { invoice } = await sendInvoice(ctx, draft.id)
  const token = invoice.publicToken!
  const doc = await printRecord("invoice", draft.id)
  expect(doc).toMatchObject({
    brand: { name: "Storefront", footer: "Call us", accent: "#005533" },
    party: { name: "Client" },
    totals: [
      ["Subtotal", "₱250.00"],
      ["Tax", "₱30.00"],
      ["Total", "₱280.00", true],
    ],
  })
  expect(doc?.notes).toContainEqual(["How to pay", "Pay by transfer"])
  expect(documentFilename(doc!)).toBe("Invoice-INV-0001.pdf")
  for (const value of [ctx.orgId, token, draft.id, customer.id, user.email])
    expect(JSON.stringify(doc)).not.toContain(value)
  const other = await newOrgOwner("Unrelated")
  other.client.asCurrentRequest()
  expect(await printRecord("invoice", draft.id)).toBeNull()
  expect(await sharedInvoice(token)).toEqual(doc)
  user.client.asCurrentRequest()
  await voidInvoice(ctx, draft.id)
  const voided = await printRecord("invoice", draft.id)
  expect(voided?.notice).toContain("Void")
  expect(voided?.notes.map(([label]) => label)).not.toContain("How to pay")
  await setFeatures(ctx, { modules: { invoicing: false } })
  expect(await printRecord("invoice", draft.id)).toBeNull()
  expect(await sharedInvoice(token)).toBeNull()
})

it("keeps register scopes on POS-only receipts and shift reports, even after revocation", async () => {
  const user = await newOrgOwner("Cafe")
  const orgId = user.orgId,
    ctx = { orgId, user }
  await setFeatures(ctx, { modules: planModules(["pos"]).modules })
  const staff = await addMember(user, "member")
  const [m] = await db
    .select()
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, staff.id)))
  const item = await createCatalogItem(ctx, {
    name: "Fitting",
    kind: "service",
    unit: "hour",
    currency: "USD",
    sku: "FIT",
    price: "10",
  })
  const reg = await saveRegister(ctx, null, { name: "Central" })
  await openShift(ctx, reg.id, { openingFloat: "0" })
  const { sale } = await checkout(ctx, {
    registerId: reg.id,
    clientKey: randomUUID(),
    lines: [{ catalogItemId: item.id, quantity: "1" }],
    payments: [{ tender: "cash", amount: "10" }],
  })
  await changeAccess(ctx, {
    type: "profile",
    id: m!.id,
    revision: 0,
    grants: [{ kind: "register", target: reg.id, rights: JOBS.Cashier! }],
  })
  staff.client.asCurrentRequest()
  expect(await printRecord("receipt", sale.id)).toMatchObject({
    brand: { name: "Cafe" },
    receipt: true,
    number: sale.number,
  })
  const report = await printRecord("shift", sale.shiftId)
  expect(report?.title).toBe("Shift report")
  expect(JSON.stringify(report)).not.toContain("-$0.00")
  await changeAccess(ctx, { type: "profile", id: m!.id, revision: 1, grants: [] })
  expect(await printRecord("receipt", sale.id)).toBeNull()
  expect(await printRecord("shift", sale.shiftId)).toBeNull()
})

it("rejects invalid document types, identifiers and unsafe branding", async () => {
  expect(await printRecord("anything", randomUUID())).toBeNull()
  expect(await printRecord("invoice", "bad-id")).toBeNull()
  expect(await sharedInvoice("bad-token")).toBeNull()
  for (const logo of [
    "https://example.org/logo.jpg",
    "data:image/svg+xml;base64,aaaa",
    "data:image/jpeg;base64,/9j/aaaa",
    "a".repeat(25000),
  ]) {
    expect(parsePatch({ documents: { logo } })).toBeNull()
  }
  expect(parsePatch({ documents: { accent: "url(https://example.org)" } })).toBeNull()
  expect(parsePatch({ documents: { logo: "", name: " Business " } })).toEqual({
    documents: { logo: "", name: "Business" },
  })
})
