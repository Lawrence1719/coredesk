import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createCatalogItem } from "@templates/catalog"
import { db } from "@templates/db"
import { auditLog, customer } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { createLocation, getProduct } from "@templates/inventory"
import { eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { GET as customers } from "@/app/(app)/customers/export/route"
import { GET as inventory } from "@/app/(app)/inventory/export/route"
import { GET as catalog } from "@/app/(app)/pos/catalog/export/route"
import { createCustomerAction, updateCustomerAction } from "@/app/actions/crm"
import { checkedValues, type FieldDefinition, fieldName } from "@/lib/custom-fields"
import { editField, fieldSet, recordFields } from "@/lib/custom-record"
import { readSpreadsheet } from "@/lib/read-spreadsheet"
import { importSheet } from "@/lib/spreadsheet-import"
import { startTracking } from "@/lib/track-catalog"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))
const request = (query = "") => new Request("http://localhost/export" + query)
const cells = (...rows: string[][]) => rows.map((values, i) => ({ line: i + 1, values }))
const zone = {
  target: "customer",
  revision: 0,
  action: "save",
  label: "Delivery zone",
  kind: "select",
  options: ["Central", "North"],
  required: true,
} as const
const definition = (orgId: string) => ({ ...zone, options: [...zone.options], orgId })

it("scopes setup to business admins, enabled modules and current revisions", async () => {
  const user = await newOrgOwner("Fields"),
    orgId = user.orgId
  const other = await newOrgOwner("Other"),
    staff = await addMember(user, "member")
  const edit = definition(orgId)
  staff.client.asCurrentRequest()
  await expect(editField(edit)).rejects.toThrow()
  other.client.asCurrentRequest()
  await expect(editField(edit)).rejects.toThrow(/business/)
  user.client.asCurrentRequest()
  await editField(edit)
  await expect(editField(edit)).rejects.toThrow(/Another admin/)
  const { fields } = await fieldSet(orgId, "customer")
  const id = fields[0]!.id
  await expect(editField({ ...edit, revision: 1, label: " DELIVERY ZONE " })).rejects.toThrow(
    /already in use/,
  )
  await expect(
    editField({ ...edit, revision: 1, id, options: ["Central", "West"] }),
  ).rejects.toThrow(/original type/)
  expect((await fieldSet(other.orgId, "customer")).fields).toEqual([])
  await setFeatures({ orgId, user }, { modules: { inventory: false } })
  await expect(editField({ ...edit, target: "product" })).rejects.toThrow(/module/)
})

it("saves parent and answers together, catches stale edits and retains hidden values", async () => {
  const user = await newOrgOwner("Store"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  const edit = definition(orgId)
  await editField(edit)
  const id = (await fieldSet(orgId, "customer")).fields[0]!.id
  const input = { name: "Park", kind: "company", status: "active" } as const
  const list = () => db.select().from(customer).where(eq(customer.orgId, orgId))
  const answer = { schemaVersion: 1, recordVersion: 0, values: { [id]: "Central" } }
  expect(await createCustomerAction(input, orgId)).toMatchObject({
    ok: false,
    fieldErrors: { [fieldName(id)]: expect.stringContaining("required") },
  })
  expect(
    await createCustomerAction(input, orgId, { ...answer, values: { [id]: "Invalid" } }),
  ).toMatchObject({ ok: false })
  expect(await list()).toHaveLength(0)
  expect(await createCustomerAction(input, orgId, answer)).toMatchObject({ ok: true })
  const record = (await list())[0]!.id
  const data = () => recordFields(orgId, "customer", record)
  expect(await data()).toMatchObject({ ...answer, recordVersion: 1 })
  expect(
    await updateCustomerAction(record, { ...input, name: "Wrong" }, orgId, answer),
  ).toMatchObject({ ok: false, error: expect.stringContaining("changed") })
  expect((await list())[0]!.name).toBe(input.name)
  await editField({ ...edit, id, revision: 1, action: "archive" })
  expect((await data()).values).toEqual({})
  expect(
    await updateCustomerAction(record, input, orgId, { ...answer, recordVersion: 1 }),
  ).toMatchObject({ ok: false })
  await editField({ ...edit, revision: 2, label: "Code", kind: "text", options: [] })
  const code = (await data()).fields[0]!.id
  expect(
    await updateCustomerAction(record, input, orgId, {
      ...(await data()),
      values: { [code]: "SECRET-42" },
    }),
  ).toMatchObject({ ok: true })
  expect(await (await customers(request())).text()).not.toContain("Central")
  await editField({ ...edit, id, revision: 3, action: "restore" })
  await editField({ ...edit, id, revision: 4, label: "Area" })
  expect((await data()).values).toEqual({ [id]: "Central", [code]: "SECRET-42" })
  const logs = await db.select().from(auditLog).where(eq(auditLog.orgId, orgId))
  expect(logs.some((l) => l.action === "customer.fields_updated")).toBe(true)
  expect(JSON.stringify(logs)).not.toContain("SECRET-42")
})

it("rechecks required fields on commit and exports only active columns in field order", async () => {
  const user = await newOrgOwner("Sheets"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  const basic = { orgId, kind: "customers", rows: cells(["name"], ["Lake"]) }
  expect(await importSheet(basic, false)).toMatchObject({ rows: [{ name: "Lake" }] })
  await editField(definition(orgId))
  expect(await importSheet(basic, true)).toMatchObject({
    rows: [{ error: expect.stringContaining("Delivery zone") }],
  })
  expect(await (await customers(request("?template=1"))).text()).toContain("field:Delivery zone")
  const header = ["name", "field:Delivery zone"]
  expect(
    await importSheet(
      { ...basic, rows: cells(header, ["Lake", "North"], ["Park", "Elsewhere"]) },
      true,
    ),
  ).toMatchObject({ rows: [{ name: "Lake" }, { error: expect.any(String) }] })
  expect(
    await importSheet(
      { ...basic, rows: cells(header, ["Lake", "North"], ["Park", "Central"]) },
      true,
    ),
  ).toEqual({ created: 2 })
  const res = await customers(request("?format=xlsx"))
  const rows = await readSpreadsheet(new File([await res.arrayBuffer()], "customers.xlsx"))
  expect(rows.map((r) => r.values.at(-1))).toEqual(["field:Delivery zone", "North", "Central"])
})

it("keeps inventory and POS spreadsheet answers separate even with the same label", async () => {
  const user = await newOrgOwner("Shop"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  await setFeatures({ orgId, user }, { business: { currency: "USD" } })
  const head = ["sku", "name", "unit", "price", "currency", "field:Style"]
  for (const target of ["product", "catalog_item"] as const) {
    await editField({ ...definition(orgId), target, label: "Style", kind: "text", options: [] })
    const pos = target === "catalog_item"
    const row = [pos ? "T02" : "T01", "Tea", "bag", "2", "USD", pos ? "Retail" : "Wholesale"]
    expect(
      await importSheet(
        {
          orgId,
          kind: pos ? "catalog" : "products",
          rows: pos ? cells([...head, "kind"], [...row, "good"]) : cells(head, row),
        },
        true,
      ),
    ).toEqual({ created: 1 })
  }
  expect(await (await inventory(request())).text()).toContain("Wholesale")
  expect(await (await catalog(request())).text()).toContain("Retail")
})

it("validates calendar dates, decimals, explicit No and unknown IDs", () => {
  const field: FieldDefinition = {
    id: randomUUID(),
    label: "Test",
    kind: "date",
    options: [],
    archived: false,
    required: true,
  }
  const check = (kind: FieldDefinition["kind"], v: string) =>
    checkedValues([{ ...field, kind }], { [field.id]: v })
  expect(() => check("date", "2025-02-29")).toThrow()
  expect(check("date", "2024-02-29")[field.id]).toBe("2024-02-29")
  expect(() => check("number", "1e4")).toThrow()
  expect(check("number", "-12.50")[field.id]).toBe("-12.50")
  expect(check("boolean", "No")[field.id]).toBe("No")
  expect(() => check("boolean", "false")).toThrow()
  expect(() => checkedValues([], { [field.id]: "forged" })).toThrow()
})

it("guards field storage for direct SQL writes", async () => {
  const contract = readFileSync(new URL("../sql/custom-fields.sql", import.meta.url), "utf8")
  const client = await db.$client.reserve()
  try {
    await client.unsafe(contract).simple()
  } finally {
    await client.unsafe("rollback")
    client.release()
  }
})

it("checks product fields before moving a POS good into stock, including the opening count", async () => {
  const user = await newOrgOwner("Warehouse"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  const ctx = { orgId, user }
  const loc = await createLocation(ctx, { name: "Shop floor" })
  const item = await createCatalogItem(ctx, {
    sku: "F1",
    name: "Tea",
    unit: "bag",
    kind: "good",
    price: "5",
    currency: "USD",
  })
  const data = { itemId: item.id, locationId: loc.id, counted: "2", cost: "1" }
  await editField({ ...definition(orgId), target: "product" })
  await expect(startTracking(ctx, data)).rejects.toThrow(/custom fields/)
  await expect(getProduct(ctx, item.id)).rejects.toThrow()
  const fields = await recordFields(orgId, "product")
  const key = fields.fields[0]!.id
  await startTracking(ctx, data, { ...fields, values: { [key]: "Central" } })
  expect((await getProduct(ctx, item.id)).onHandMilli).toBe(2000)
  expect((await recordFields(orgId, "product", item.id)).values[key]).toBe("Central")
})
