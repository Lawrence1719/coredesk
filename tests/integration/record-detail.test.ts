import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { recordHistory } from "@templates/audit"
import { createCatalogItem } from "@templates/catalog"
import { planPreset } from "@templates/core/modules"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { employee, expense, member } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import { LocalStorage, listFiles, setStorage } from "@templates/files"
import { createProduct } from "@templates/inventory"
import { checkout, openShift, saveRegister } from "@templates/pos"
import { and, eq } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { DELETE, GET } from "@/app/api/files/[id]/route"
import { POST } from "@/app/api/files/route"
import { deskAccess } from "@/lib/desk-access"
import { searchRecords } from "@/lib/global-search"
import { productImages, productMedia } from "@/lib/product-media"
import { canAccessAttachment, visibleFiles } from "@/lib/record-access"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn(), flushEvents: vi.fn() }))

function upload(type: string, id?: string) {
  const body = new FormData()
  body.set("file", new Blob(["customer pricing"], { type: "text/plain" }), "ratesheet.txt")
  body.set("attachType", type)
  if (id) body.set("attachId", id)
  return POST(new Request("http://localhost/api/files", { method: "POST", body }))
}

it("checks the linked record for uploads, list, search, download and delete even for the uploader", async () => {
  const user = await newOrgOwner("Office")
  const other = await newOrgOwner("Elsewhere")
  const { orgId } = user,
    ctx = { orgId, user }
  await setFeatures(ctx, { modules: planPreset("full").modules })
  const [m] = await db.select().from(member).where(eq(member.organizationId, orgId))
  const c = await createCustomer(ctx, { name: "River Cafe", kind: "company", status: "lead" })
  const target = { type: "customer", id: c.id }
  user.client.asCurrentRequest()
  const history = await recordHistory(orgId, target)
  expect(history.length).toBeGreaterThan(0)
  expect(Object.keys(history[0]!).sort()).toEqual(["actorName", "createdAt", "id", "summary"])
  expect(await recordHistory(other.orgId, target)).toEqual([])
  expect(await recordHistory(orgId, { ...target, type: "product" })).toEqual([])
  const dir = await mkdtemp(path.join(tmpdir(), "record-files-"))
  setStorage(new LocalStorage(dir))
  try {
    expect((await upload("customer")).status).toBe(400)
    expect((await upload("unknown", c.id)).status).toBe(404)
    expect((await upload("supplier", c.id)).status).toBe(404)
    const result = await upload("customer", c.id)
    expect(result.status).toBe(201)
    const { id } = await result.json()
    const opts = { params: Promise.resolve({ id }) },
      request = new Request("http://localhost/api/files/" + id)
    const list = async () => listFiles(ctx, { visible: await visibleFiles(await deskAccess()) })
    const search = async () => (await searchRecords({ memberId: m!.id, q: "ratesheet" })).items
    expect(await list()).toMatchObject([{ id }])
    expect(await search()).toMatchObject([{ href: "/api/files/" + id }])
    expect(await (await GET(request, opts)).text()).toBe("customer pricing")
    await setFeatures(ctx, { modules: { crm: false } })
    expect(await list()).toEqual([])
    expect(await search()).toEqual([])
    expect((await GET(request, opts)).status).toBe(404)
    expect((await DELETE(request, opts)).status).toBe(404)
    expect((await upload("customer", c.id)).status).toBe(404)
    await setFeatures(ctx, { modules: { crm: true, files: false } })
    expect((await GET(request, opts)).status).toBe(403)
    await setFeatures(ctx, { modules: { files: true } })
    other.client.asCurrentRequest()
    expect(await canAccessAttachment(other.orgId, target)).toBe(false)
    user.client.asCurrentRequest()
    expect((await DELETE(request, opts)).status).toBe(204)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it("keeps product images distinct from ordinary attachments and enforces record, role and module access", async () => {
  const user = await newOrgOwner("Goods")
  const staff = await addMember(user, "member")
  const other = await newOrgOwner("Other shop")
  const { orgId } = user
  const ctx = { orgId, user }
  const modules = planPreset("full").modules
  await setFeatures(ctx, { modules })
  await setFeatures({ orgId: other.orgId, user: other }, { modules })
  const { id } = await createProduct(ctx, {
    name: "Coffee",
    sku: "COFFEE",
    price: "5",
    currency: "USD",
    unit: "bag",
  })
  const dir = await mkdtemp(path.join(tmpdir(), "product-files-"))
  setStorage(new LocalStorage(dir))
  function addImage(type = "product_image") {
    const body = new FormData()
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    )
    body.set("file", new Blob([bytes]), "sample.png")
    body.set("attachType", type)
    body.set("attachId", id)
    return POST(new Request("http://localhost/api/files", { method: "POST", body }))
  }
  try {
    user.client.asCurrentRequest()
    expect((await upload("product_image", id)).status).toBe(415)
    const cover = await addImage()
    expect(cover.status).toBe(201)
    const image = await cover.json()
    expect((await upload("product", id)).status).toBe(201)
    expect((await addImage("product")).status).toBe(201)
    expect((await productImages(orgId, [id])).get(id)).toBe(image.id)
    expect(await productMedia(orgId, id)).toMatchObject({ imageId: image.id })
    const all = await listFiles(ctx, { attachedTo: { type: ["product", "product_image"], id } })
    expect(all).toHaveLength(3)
    const inline = () =>
      GET(new Request("http://localhost/api/files/" + image.id + "?inline=1"), {
        params: Promise.resolve({ id: image.id }),
      })
    expect((await inline()).headers.get("content-type")).toBe("image/png")
    staff.client.asCurrentRequest()
    expect((await addImage()).status).toBe(403)
    expect((await inline()).status).toBe(200)
    other.client.asCurrentRequest()
    expect((await inline()).status).toBe(404)
    expect((await addImage()).status).toBe(404)
    expect((await productImages(orgId, [id])).size).toBe(0)
    user.client.asCurrentRequest()
    const replacement = await (await addImage()).json()
    expect((await productImages(orgId, [id])).get(id)).toBe(replacement.id)
    await setFeatures(ctx, { modules: { files: false } })
    expect(await productMedia(orgId, id)).toBeUndefined()
    expect((await productImages(orgId, [id])).size).toBe(0)
    expect((await inline()).status).toBe(403)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it("does not grant employee documents to directory readers or expose another person's claims", async () => {
  const user = await newOrgOwner("Studio"),
    staff = await addMember(user, "member")
  const { orgId } = user
  await setFeatures({ orgId, user }, { modules: planPreset("full").modules })
  const [e] = await db
    .insert(employee)
    .values({ orgId, name: "Pat Garcia", startDate: "2025-01-01", employmentType: "full_time" })
    .returning()
  const [theirs, mine] = await db
    .insert(expense)
    .values(
      [user, staff].map((u) => ({
        orgId,
        category: "Trip",
        description: "Train",
        spentOn: "2026-01-01",
        amountCents: 100,
        currency: "USD",
        paidVia: "card" as const,
        submittedBy: u.id,
      })),
    )
    .returning()
  const access = (type: string, id: string) => canAccessAttachment(orgId, { type, id })
  user.client.asCurrentRequest()
  expect(await access("employee", e!.id)).toBe(true)
  expect(await access("expense", mine!.id)).toBe(true)
  staff.client.asCurrentRequest()
  expect(await access("employee", e!.id)).toBe(false)
  expect(await access("expense", theirs!.id)).toBe(false)
  expect(await access("expense", mine!.id)).toBe(true)
})

async function membership(orgId: string, userId: string) {
  const [m] = await db
    .select()
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, userId)))
  return m!.id
}

it("respects register grants on both sales and shift attachments after revocation", async () => {
  const user = await newOrgOwner("Shop")
  const orgId = user.orgId,
    ctx = { orgId, user }
  const staff = await addMember(user, "member")
  await setFeatures(ctx, { modules: planPreset("full").modules, business: { currency: "USD" } })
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
  const saleAccess = (id: string) => canAccessAttachment(orgId, { type: "pos_sale", id })
  const shiftAccess = (id: string) => canAccessAttachment(orgId, { type: "pos_shift", id })
  expect(await saleAccess(a.sale.id)).toBe(true)
  expect(await saleAccess(b.sale.id)).toBe(false)
  expect(await shiftAccess(a.sale.shiftId)).toBe(true)
  expect(await shiftAccess(b.sale.shiftId)).toBe(false)
  await changeAccess(ctx, { type: "profile", id: memberId, revision: 1, grants: [] })
  expect(await saleAccess(a.sale.id)).toBe(false)
  expect(await shiftAccess(a.sale.shiftId)).toBe(false)
})
