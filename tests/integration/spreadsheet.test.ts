import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import {
  auditLog,
  catalogItem,
  crmActivity,
  customer,
  product,
  stockMovement,
} from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { eq } from "drizzle-orm"
import { expect, it } from "vitest"
import { GET as customers } from "@/app/(app)/customers/export/route"
import { GET as inventory } from "@/app/(app)/inventory/export/route"
import { GET as catalog } from "@/app/(app)/pos/catalog/export/route"
import { readSpreadsheet } from "@/lib/read-spreadsheet"
import { spreadsheetResponse } from "@/lib/spreadsheet-export"
import { importSheet } from "@/lib/spreadsheet-import"
import { addMember, newOrgOwner } from "../setup/client"

const request = (q = "") => new Request("http://localhost/export" + q)
const cells = (...rows: string[][]) => rows.map((values, i) => ({ line: i + 1, values }))
const read = async (res: Response) =>
  readSpreadsheet(new File([await res.arrayBuffer()], "export.xlsx"))
const products = ["sku", "name", "unit", "currency", "price", "barcode", "on_hand"]
const line = ["0012", "Coffee", "bag", "PHP", "15.50", "000459", "99"]

it("validates the whole file before creating anything; never loads opening stock", async () => {
  const user = await newOrgOwner("Cafe"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  const list = () => db.select().from(product).where(eq(product.orgId, orgId))
  const input = { orgId, kind: "products", rows: cells(products, line) }
  for (const bad of [
    ["0012", "Tea", "box", "PHP", "1", "", "0"],
    ["ambiguous", "Tea", "bag", "PHP", "12,50", "", "0"],
    ["milk", "Milk", "box", "PHP", "bad", "", "0"],
    ["third", "Third", "box", "PHP", "30", "000459", "0"],
  ]) {
    const r = await importSheet({ ...input, rows: cells(products, line, bad) }, true)
    expect(r).toMatchObject({ rows: [{ line: 2 }, { line: 3, error: expect.any(String) }] })
  }
  expect(await importSheet(input, false)).toMatchObject({ rows: [{ name: "Coffee" }] })
  expect(await list()).toHaveLength(0)
  expect(await importSheet(input, true)).toEqual({ created: 1 })
  expect(await importSheet(input, true)).toMatchObject({ rows: [{ error: expect.any(String) }] })
  expect(await list()).toMatchObject([{ sku: "0012", priceCents: 1550, barcode: "000459" }])
  expect(await db.select().from(stockMovement).where(eq(stockMovement.orgId, orgId))).toHaveLength(
    0,
  )
  expect((await inventory(request("?ids=bad&format=xlsx"))).status).toBe(400)
  const res = await inventory(request("?format=xlsx&q=coffee&page=2"))
  expect(res.headers.get("cache-control")).toContain("no-store")
  const rows = await read(res)
  expect(rows[1]!.values.slice(0, 5)).toEqual(["0012", "Coffee", "bag", "PHP", "15.5"])
  expect(rows[1]!.values[6]).toBe("000459")
  expect(rows[1]!.values.at(-2)).toBe("0")
  expect(await (await inventory(request("?q=none"))).text()).not.toContain("Coffee")
})

it("preserves CSV quoting, safe literal text, selected customer filters, timelines and audit history", async () => {
  const user = await newOrgOwner("Agency"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  const rows = await readSpreadsheet(
    new File(
      [
        '\uFEFFname,email,address,phone,tags\r\n"=1+2",one@example.org,"Unit ""A"", Main\r\nMakati",+639170000000,"a;b"\r\nBeta,b@example.org,,,\r\n',
      ],
      "input.csv",
    ),
  )
  const input = { orgId, kind: "customers", rows }
  const both = await Promise.all([importSheet(input, true), importSheet(input, true)])
  expect(both.filter((r) => "created" in r)).toHaveLength(1)
  const saved = await db.select().from(customer).where(eq(customer.orgId, orgId))
  expect(saved).toHaveLength(2)
  const first = saved.find((r) => r.name === "=1+2")!
  expect(first.tags).toEqual(["a", "b"])
  expect(
    await db.select().from(crmActivity).where(eq(crmActivity.customerId, first.id)),
  ).toHaveLength(1)
  expect(await db.select().from(auditLog).where(eq(auditLog.targetId, first.id))).toMatchObject([
    { action: "customer.created", actorId: user.id },
  ])
  const csv = await (await customers(request())).text()
  expect(csv).toContain("'=1+2")
  const data = await read(await customers(request("?format=xlsx&ids=" + first.id)))
  expect(data).toHaveLength(2)
  expect(data[1]!.values[0]).toBe("=1+2")
  expect(data[1]!.values[4]).toBe("+639170000000")
  expect(data[1]!.values[6]?.replaceAll("\r", "")).toBe('Unit "A", Main\nMakati')
  expect(await importSheet({ ...input, rows: cells(["name"], [" beta "]) }, true)).toMatchObject({
    rows: [{ error: expect.any(String) }],
  })
})

it("supports POS alone, checks till currency and rechecks authorization on save", async () => {
  const user = await newOrgOwner("Studio"),
    orgId = user.orgId
  const ctx = { user, orgId }
  await setFeatures(ctx, { modules: planModules(["pos"]).modules, business: { currency: "USD" } })
  user.client.asCurrentRequest()
  const head = ["kind", "sku", "name", "unit", "price", "currency"]
  const item = ["service", "A", "Lesson", "hour", "15", "USD"]
  const input = { orgId, kind: "catalog", rows: cells(head, item) }
  expect(
    await importSheet({ ...input, rows: cells(head, [...item.slice(0, 5), "EUR"]) }, true),
  ).toMatchObject({ rows: [{ error: expect.stringContaining("USD") }] })
  expect(await importSheet(input, true)).toEqual({ created: 1 })
  expect((await read(await catalog(request("?format=xlsx"))))[1]!.values[1]).toBe("Lesson")
  expect(
    await importSheet({ ...input, kind: "products", rows: cells(products, line) }, true),
  ).toHaveProperty("error")
  expect((await inventory(request("?format=xlsx"))).status).toBe(403)
  const next = { ...input, rows: cells(head, ["good", "B", "Book", "each", "12", "USD"]) }
  expect(await importSheet(next, false)).toMatchObject({ rows: [{ name: "Book" }] })
  const staff = await addMember(user, "member")
  staff.client.asCurrentRequest()
  expect(await importSheet(next, true)).toHaveProperty("error")
  expect((await catalog(request())).status).toBe(403)
  const other = await newOrgOwner("Other")
  other.client.asCurrentRequest()
  expect(await importSheet(next, true)).toHaveProperty("error")
  expect(await db.select().from(catalogItem).where(eq(catalogItem.orgId, orgId))).toHaveLength(1)
})

it("rejects unknown columns, invalid batches, unsupported formats and malformed files", async () => {
  const user = await newOrgOwner("Team")
  user.client.asCurrentRequest()
  for (const headers of [
    ["name", "Name"],
    ["name", "ownerId"],
    ["name", "orgId"],
    ["email", "status"],
  ]) {
    expect(
      await importSheet(
        { kind: "customers", orgId: user.orgId, rows: cells(headers, ["Demo", "x"]) },
        true,
      ),
    ).toHaveProperty("error")
  }
  expect(
    await importSheet(
      { kind: "customers", orgId: user.orgId, rows: cells(["name"], ...Array(251).fill(["Demo"])) },
      true,
    ),
  ).toHaveProperty("error")
  await expect(readSpreadsheet(new File(["not a workbook"], "x.xlsx"))).rejects.toThrow()
  await expect(
    readSpreadsheet(new File(["name\n" + "demo\n".repeat(251)], "x.csv")),
  ).rejects.toThrow()
  expect((await spreadsheetResponse(request("?format=html"), "test", [["name"]])).status).toBe(400)
})

it("round-trips a template-shaped Excel upload without inferring formulas or changing identifiers", async () => {
  const user = await newOrgOwner("Goods"),
    orgId = user.orgId
  user.client.asCurrentRequest()
  const data = [
    ["sku", "name", "unit", "currency", "price", "barcode", "description"],
    ["00072", "Tea, black", "pcs", "PHP", 21.75, "000012", "+display only"],
  ]
  const res = await spreadsheetResponse(request("?format=xlsx"), "input", data)
  const input = { orgId, kind: "products", rows: await read(res) }
  expect(await importSheet(input, true)).toEqual({ created: 1 })
  const file = await (await inventory(request())).text()
  expect(file).toContain('"000012"')
  expect(file).toContain("'+" + "display only")
  const out = await read(await inventory(request("?format=xlsx")))
  expect(out[1]?.values.slice(0, 8)).toEqual([
    "00072",
    "Tea, black",
    "pcs",
    "PHP",
    "21.75",
    "",
    "000012",
    "+display only",
  ])
  const staff = await addMember(user, "member")
  staff.client.asCurrentRequest()
  expect((await inventory(request("?template=1"))).status).toBe(403)
  expect(await importSheet(input, false)).toHaveProperty("error")
  user.client.asCurrentRequest()
  await setFeatures({ orgId, user }, { modules: { inventory: false } })
  expect(await importSheet(input, true)).toHaveProperty("error")
  expect((await inventory(request("?format=xlsx"))).status).toBe(403)
})
