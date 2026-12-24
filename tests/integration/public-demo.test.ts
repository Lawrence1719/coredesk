import { demoEmail, demoPermissions, demoRole } from "@templates/auth/demo-policy"
import { can, getSession } from "@templates/auth/guards"
import { db } from "@templates/db"
import {
  account,
  member,
  organization,
  organizationRole,
  session,
  user,
} from "@templates/db/schema"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { TestClient } from "../setup/client"

const orgId = vi.hoisted(() => {
  const id = crypto.randomUUID()
  vi.stubEnv("COREDESK_DEMO_ORG_ID", id)
  return id
})

describe("public demo", () => {
  const guestId = crypto.randomUUID()
  const createdAt = new Date()
  beforeAll(async () => {
    await db.insert(user).values({ id: guestId, name: "Demo Visitor", email: demoEmail })
    await db
      .insert(organization)
      .values({ id: orgId, name: "Example", slug: `public-demo-${orgId}`, createdAt })
    await db
      .insert(organizationRole)
      .values({ organizationId: orgId, role: demoRole, permission: demoPermissions })
    await db
      .insert(member)
      .values({ organizationId: orgId, userId: guestId, role: demoRole, createdAt })
  })
  afterAll(async () => {
    await db.delete(organization).where(eq(organization.id, orgId))
    await db.delete(user).where(eq(user.id, guestId))
    vi.unstubAllEnvs()
  })

  it("issues distinct short sessions for one passwordless visitor", async () => {
    const a = new TestClient()
    const b = new TestClient()
    for (const client of [a, b]) {
      expect(await client.call("/sign-in/demo", {})).toEqual({
        status: 200,
        data: { success: true },
      })
      client.asCurrentRequest()
      const current = await getSession()
      expect(current?.user.id).toBe(guestId)
      expect(current?.session.activeOrganizationId).toBe(orgId)
      expect(current?.session.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 3600000)
    }
    expect(await db.select().from(account).where(eq(account.userId, guestId))).toHaveLength(0)
    expect(await db.select().from(session).where(eq(session.userId, guestId))).toHaveLength(2)
    await a.call("/sign-out", {})
    expect((await b.call("/get-session")).data.user.id).toBe(guestId)
    expect(await can({ pos: ["sell"] })).toBe(true)
    expect(await can({ inventory: ["move"] })).toBe(true)
    expect(await can({ member: ["update"] })).toBe(false)
    expect(await can({ organization: ["update"] })).toBe(false)
    expect(await can({ invoice: ["send"] })).toBe(false)
  })

  it("does not accept a visitor-supplied identity or allow public registration", async () => {
    const client = new TestClient()
    expect((await client.call("/sign-in/demo", { userId: guestId })).status).toBe(400)
    expect(
      (
        await client.call("/sign-up/email", {
          email: "visitor@example.test",
          password: "test-only-string",
          name: "Visitor",
        })
      ).status,
    ).toBe(400)
  })

  it("rejects account changes and access to other sessions and workspaces", async () => {
    const client = new TestClient()
    expect((await client.call("/sign-in/demo", {})).status).toBe(200)
    expect((await client.call("/list-sessions")).status).toBe(403)
    expect((await client.call("/update-user", { name: "Changed" })).status).toBe(403)
    expect(
      (await client.call("/organization/create", { name: "Other", slug: "other" })).status,
    ).toBe(403)
    expect((await client.call("/organization/set-active", { organizationId: null })).status).toBe(
      403,
    )
  })

  it("fails closed for new and existing sessions if the visitor is promoted", async () => {
    const client = new TestClient()
    await client.call("/sign-in/demo", {})
    client.asCurrentRequest()
    expect((await getSession())?.user.id).toBe(guestId)
    await db.update(member).set({ role: "owner" }).where(eq(member.userId, guestId))
    expect(await getSession()).toBeNull()
    expect((await new TestClient().call("/sign-in/demo", {})).status).toBe(403)
  })
})
