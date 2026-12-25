import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createCatalogItem } from "@templates/catalog"
import { db } from "@templates/db"
import { product, project, task } from "@templates/db/schema"
import { createLocation, createProduct, updateProduct } from "@templates/inventory"
import { eq, sql } from "drizzle-orm"
import { expect, it } from "vitest"
import { importSheet } from "@/lib/spreadsheet-import"
import { startTracking } from "@/lib/track-catalog"
import { newOrgOwner } from "../setup/client"

async function shop() {
  const user = await newOrgOwner("References")
  return { user, orgId: user.orgId }
}
const item = { name: "Coffee", unit: "bag", price: "5", currency: "USD" as const }
it("guards references and scan values for direct SQL clients", async () => {
  const client = await db.$client.reserve()
  try {
    await client
      .unsafe(readFileSync(new URL("../sql/automatic-references.sql", import.meta.url), "utf8"))
      .simple()
  } finally {
    await client`rollback`
    client.release()
  }
})
it("installs every automatic series once, without replacing existing document counters", async () => {
  const triggers = await db.execute<{ name: string; prefix: string }>(
    sql`select tgrelid::regclass::text as name, split_part(encode(tgargs,'escape'),chr(92),1) as prefix from pg_trigger where tgfoid='assign_business_ref'::regproc`,
  )
  expect(Object.fromEntries(triggers.map((r) => [r.name, r.prefix]))).toEqual({
    booking: "BK",
    customer: "CON",
    deal: "DEAL",
    file: "FILE",
    form: "FRM",
    form_submission: "SUB",
    employee: "EMP",
    leave_request: "LV",
    location: "LOC",
    expense: "EXP",
    membership: "MEM",
    payroll_run: "RUN",
    pos_shift: "SHIFT",
    bom: "BOM",
    production_machine: "MCH",
    project: "PRJ",
    task: "TSK",
  })
})
it("serializes the shared SKU pool, protects manual codes and preserves tracking identity", async () => {
  const ctx = await shop(),
    other = await shop()
  const location = await createLocation(ctx, { name: "Front" })
  expect(location.businessRef).toBe("LOC-000001")
  await createProduct(ctx, { ...item, sku: "SKU-000001", barcode: "00017" })
  await expect(createCatalogItem(ctx, { ...item, kind: "service", sku: "00017" })).rejects.toThrow()
  const [p, c] = await Promise.all([
    createProduct(ctx, item),
    createCatalogItem(ctx, { ...item, sku: "  ", kind: "good" }),
  ])
  expect([p.sku, c.sku].sort()).toEqual(["SKU-000002", "SKU-000003"])
  expect((await createProduct(other, item)).sku).toBe("SKU-000001")
  await expect(updateProduct(ctx, p.id, item)).rejects.toThrow()
  await updateProduct(ctx, p.id, { ...item, sku: "Label-07" })
  await expect(createProduct(ctx, { ...item, sku: p.sku })).rejects.toThrow()
  await expect(
    startTracking(ctx, { itemId: c.id, locationId: location.id, counted: "0", cost: "0" }),
  ).resolves.toMatchObject({ id: c.id, sku: c.sku })
  expect((await createProduct(ctx, item)).sku).toBe("SKU-000004")
})
it("rolls back failed creation, replays a committed save only once and separates record types", async () => {
  const ctx = await shop(),
    key = { requestId: randomUUID() }
  await expect(
    createProduct(
      ctx,
      item,
      async () => {
        throw Error("custom fields")
      },
      key,
    ),
  ).rejects.toThrow("custom fields")
  const [a, b] = await Promise.all([
    createProduct(ctx, item, undefined, key),
    createProduct(ctx, item, undefined, key),
  ])
  expect(a.id).toBe(b.id)
  expect(a.sku).toBe("SKU-000001")
  await expect(createProduct(ctx, { ...item, name: "Tea" }, undefined, key)).rejects.toThrow(
    "different details",
  )
  const [board] = await db.insert(project).values({ orgId: ctx.orgId, name: "Opening" }).returning()
  const [todo] = await db
    .insert(task)
    .values({ orgId: ctx.orgId, title: "Count", projectId: board!.id })
    .returning()
  expect(board!.businessRef).toBe("PRJ-000001")
  expect(todo!.businessRef).toBe("TSK-000001")
})
it("reserves supplied values before blanks and returns the same source mapping on retry", async () => {
  const { user, orgId } = await shop()
  user.client.asCurrentRequest()
  const rows = [
    ["sku", "name", "unit", "price", "currency", "barcode"],
    ["", "Tea", "kg", "4", "USD", ""],
    ["SKU-000001", "Coffee", "bag", "5", "USD", "sku-000002"],
    ["", "Milk", "box", "2", "USD", ""],
  ].map((values, i) => ({ line: i + 1, values }))
  const input = { kind: "products", orgId, requestId: randomUUID(), rows }
  expect(await importSheet(input, false)).toMatchObject({
    rows: [{ detail: expect.stringContaining("Automatic") }, {}, {}],
  })
  const saved = await importSheet(input, true)
  expect(saved).toMatchObject({
    created: 3,
    assigned: [
      { line: 2, detail: "SKU-000003" },
      { line: 3, detail: "SKU-000001" },
      { line: 4, detail: "SKU-000004" },
    ],
  })
  expect(await importSheet(input, true)).toEqual(saved)
  expect(await db.select().from(product).where(eq(product.orgId, orgId))).toHaveLength(3)
})
