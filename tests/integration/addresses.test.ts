import { createCustomer, getCustomer, updateCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { addressInput, countries, emptyAddress, formatAddress } from "@templates/db/address"
import { invoice } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createEmployee, getEmployee } from "@templates/hr"
import { createLocation, listLocations } from "@templates/inventory"
import { createDraft, getInvoice, sendInvoice } from "@templates/invoicing"
import { createOrder, orderOptions } from "@templates/orders"
import { createSupplier, getSupplier } from "@templates/purchasing"
import { eq } from "drizzle-orm"
import { expect, it } from "vitest"
import { sharedInvoice } from "@/lib/print-record"
import { newOrgOwner } from "../setup/client"

const billing = {
  ...emptyAddress("Unit 5"),
  country: "PH",
  city: "Makati",
  postal: "0123",
  shipping: false,
}
const shipping = { ...emptyAddress("Warehouse"), kind: "Shipping" as const, billing: false }
const book = [billing, shipping]
const input = { kind: "company" as const, status: "active" as const, name: "Client" }
it("validates defaults, ISO codes, sizes and malformed input, keeping postal codes as text", () => {
  expect(Object.keys(countries)).toHaveLength(249)
  expect(formatAddress(billing)).toBe("Unit 5\nMakati 0123\nPhilippines")
  expect(addressInput(true).parse(JSON.stringify(book))).toEqual(book)
  expect(addressInput().safeParse(book).success).toBe(false)
  for (const data of [
    "{",
    [emptyAddress()],
    [billing],
    [...book, shipping],
    [{ ...emptyAddress("One"), country: "constructor" }],
    [{ ...emptyAddress("x".repeat(500)), city: "City" }],
  ])
    expect(addressInput(true).safeParse(data).success).toBe(false)
})
it("keeps old text, shares addresses across roles and uses shipping for new orders", async () => {
  const user = await newOrgOwner("Address book")
  const ctx = { orgId: user.orgId, user }
  const legacy = await createCustomer(ctx, { ...input, address: "Original\nAddress" })
  expect(legacy.address).toBe("Original\nAddress")
  const c = await updateCustomer(ctx, legacy.id, {
    ...input,
    addressBook: book,
    address: "ignored",
  })
  expect(c.address).toBe(formatAddress(billing))
  expect((await orderOptions(ctx)).customers.find((row) => row.id === c.id)?.address).toBe(
    "Warehouse",
  )
  const order = {
    customerId: c.id,
    orderDate: "2026-06-01",
    currency: "PHP" as const,
    lines: [{ description: "Service", quantity: "1", unitPrice: "150" }],
  }
  expect((await createOrder(ctx, order)).shippingAddress).toBe("Warehouse")
  expect((await createOrder(ctx, { ...order, shippingAddress: "" })).shippingAddress).toBeNull()
  const other = await newOrgOwner("Other business")
  await expect(getCustomer({ orgId: other.orgId }, c.id)).rejects.toThrow()
  const supplier = await createSupplier(ctx, {
    name: "Supplier",
    currency: "PHP",
    addressBook: book,
  })
  expect((await getSupplier(ctx.orgId, supplier.id))?.addressBook).toEqual(book)
  await updateCustomer(ctx, c.id, { ...input, addressBook: [] })
  expect((await getCustomer(ctx, c.id)).customer.address).toBeNull()
})
it("persists location details and redacts structured employee addresses alongside private text", async () => {
  const user = await newOrgOwner("Privacy")
  const ctx = { orgId: user.orgId, user }
  const addressBook = [emptyAddress("Private street")]
  await createLocation(ctx, { name: "Warehouse", addressBook })
  expect((await listLocations(ctx))[0]?.addressBook).toEqual(addressBook)
  const e = await createEmployee(ctx, {
    name: "Worker",
    employmentType: "full_time",
    startDate: "2025-03-01",
    addressBook,
  })
  expect((await getEmployee(ctx, e.id, { showPrivate: true })).employee.addressBook).toEqual(
    addressBook,
  )
  expect((await getEmployee(ctx, e.id)).employee).not.toHaveProperty("addressBook")
})
it("freezes billing and issuer details when sent, including the public document", async () => {
  const user = await newOrgOwner("Seller")
  const ctx = { orgId: user.orgId, user }
  await setFeatures(ctx, { documents: { addressBook: [emptyAddress("Original office")] } })
  const c = await createCustomer(ctx, {
    ...input,
    addressBook: [
      { ...shipping, shipping: true },
      { ...billing, kind: "Billing" },
    ],
  })
  const draft = await createDraft(ctx, "invoice", {
    customerId: c.id,
    issueDate: "2026-06-01",
    currency: "PHP",
    lines: [{ description: "Service", quantity: "1", unitPrice: "150" }],
  })
  expect((await getInvoice(ctx, draft.id)).customer?.address).toBe(formatAddress(billing))
  const sent = await sendInvoice(ctx, draft.id)
  await updateCustomer(ctx, c.id, { ...input, address: "New address" })
  await setFeatures(ctx, { documents: { addressBook: [emptyAddress("New office")] } })
  expect((await getInvoice(ctx, draft.id)).customer?.address).toBe(formatAddress(billing))
  const publicDoc = await sharedInvoice(sent.invoice.publicToken!)
  expect(publicDoc?.brand.details).toBe("Original office")
  expect(publicDoc?.party?.details).toBe(formatAddress(billing))
  expect(JSON.stringify(publicDoc)).not.toContain("New office")
  await expect(
    db.update(invoice).set({ billingAddress: "Changed" }).where(eq(invoice.id, draft.id)),
  ).rejects.toThrow()
})
