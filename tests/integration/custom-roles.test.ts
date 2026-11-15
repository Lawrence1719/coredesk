/**
 * Roles a business makes itself: the ready-made job roles, the permission catalog,
 * and the rule that nobody hands out more access than they have.
 */
import { HIDDEN_RESOURCES, PERMISSION_GROUPS, PRESET_ROLES } from "@templates/auth/catalog"
import { statements } from "@templates/auth/permissions"
import {
  addPresetRoles,
  createRole,
  deleteRole,
  grantableRoles,
  listRoles,
  RoleError,
  updateRole,
} from "@templates/auth/roles"
import { db } from "@templates/db"
import { auditLog, member, organizationRole } from "@templates/db/schema"
import { and, eq } from "drizzle-orm"
import { describe, expect, it } from "vitest"

import { addMember, isDenied, newOrgOwner, type TestClient } from "../setup/client"

const can = async (c: TestClient, permissions: Record<string, string[]>) =>
  (await c.call("/organization/has-permission", { permissions })).data?.success === true

describe("permission catalog", () => {
  it("names every action exactly once", () => {
    const listed = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => `${i.resource}:${i.action}`))
    expect(new Set(listed).size).toBe(listed.length)
    const all = Object.entries(statements)
      .filter(([r]) => !(HIDDEN_RESOURCES as readonly string[]).includes(r))
      .flatMap(([r, actions]) => actions.map((a) => `${r}:${a}`))
    expect(listed.sort()).toEqual(all.sort())
  })

  it("ready-made roles only use real actions", () => {
    for (const p of PRESET_ROLES)
      for (const [r, actions] of Object.entries(p.permission))
        for (const a of actions ?? [])
          expect((statements as Record<string, readonly string[]>)[r]).toContain(a)
  })
})

describe("ready-made roles", () => {
  it("every new business starts with them", async () => {
    const org = await newOrgOwner("Roastery")
    org.client.asCurrentRequest()
    const names = (await listRoles(org.orgId)).map((r) => r.name)
    expect(names).toEqual([
      "owner",
      "admin",
      "member",
      "manager",
      "cashier",
      "accountant",
      "warehouse",
      "viewer",
    ])
  })

  it("a cashier can sell but not refund, and a viewer can't change anything", async () => {
    const org = await newOrgOwner("Cafe")
    const cashier = await addMember(org, "cashier")
    expect(await can(cashier.client, { pos: ["sell"] })).toBe(true)
    expect(await can(cashier.client, { pos: ["refund"] })).toBe(false)
    expect(await can(cashier.client, { member: ["update"] })).toBe(false)

    const viewer = await addMember(org, "viewer")
    expect(await can(viewer.client, { invoice: ["read"] })).toBe(true)
    expect(await can(viewer.client, { invoice: ["write"] })).toBe(false)
  })

  it("deleted ones can be added back", async () => {
    const org = await newOrgOwner("Shop")
    org.client.asCurrentRequest()
    await deleteRole("viewer")
    expect((await listRoles(org.orgId)).some((r) => r.name === "viewer")).toBe(false)
    expect((await addPresetRoles()).added).toBe(1)
    expect((await listRoles(org.orgId)).some((r) => r.name === "viewer")).toBe(true)
  })
})

describe("making and editing roles", () => {
  it("creates a role with only the ticked actions, and logs it", async () => {
    const org = await newOrgOwner("Bakery")
    org.client.asCurrentRequest()
    await createRole({
      name: "  Shift Lead ",
      description: "Runs the floor",
      permission: { pos: ["read", "sell", "refund"], team: ["create"], made: ["up"] } as never,
    })
    const role = (await listRoles(org.orgId)).find((r) => r.name === "shift lead")
    expect(role?.label).toBe("Shift lead")
    expect(role?.permission).toEqual({ pos: ["read", "sell", "refund"] })
    const [log] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.orgId, org.orgId), eq(auditLog.action, "role.created")))
    expect(log?.summary).toBe("Created the Shift lead role")

    const lead = await addMember(org, "shift lead")
    expect(await can(lead.client, { pos: ["refund"] })).toBe(true)
  })

  it("refuses bad names and empty roles", async () => {
    const org = await newOrgOwner("Bakery")
    org.client.asCurrentRequest()
    await expect(
      createRole({ name: "Admin", permission: { pos: ["read"] } }),
    ).rejects.toMatchObject({
      fieldErrors: { name: expect.stringContaining("built-in") },
    })
    await expect(
      createRole({ name: "cashier", permission: { pos: ["read"] } }),
    ).rejects.toMatchObject({
      fieldErrors: { name: "That name is taken." },
    })
    await expect(createRole({ name: "nothing", permission: {} })).rejects.toMatchObject({
      fieldErrors: { permission: expect.any(String) },
    })
    await expect(
      createRole({ name: "x".repeat(41), permission: { pos: ["read"] } }),
    ).rejects.toBeInstanceOf(RoleError)
  })

  it("renaming a role moves the people who hold it", async () => {
    const org = await newOrgOwner("Bakery")
    const c = await addMember(org, "cashier")
    org.client.asCurrentRequest()
    const cashier = (await listRoles(org.orgId)).find((r) => r.name === "cashier")!
    await updateRole("cashier", { name: "Front desk", permission: cashier.permission })
    const [m] = await db.select({ role: member.role }).from(member).where(eq(member.id, c.memberId))
    expect(m?.role).toBe("front desk")
    expect(await can(c.client, { pos: ["sell"] })).toBe(true)
  })

  it("won't delete a role people still hold", async () => {
    const org = await newOrgOwner("Bakery")
    await addMember(org, "warehouse")
    org.client.asCurrentRequest()
    await expect(deleteRole("warehouse")).rejects.toThrow("People still have this role")
    await deleteRole("accountant")
    const left = await db
      .select({ role: organizationRole.role })
      .from(organizationRole)
      .where(eq(organizationRole.organizationId, org.orgId))
    expect(left.map((r) => r.role)).not.toContain("accountant")
  })

  it("built-in roles can't be edited or deleted", async () => {
    const org = await newOrgOwner("Bakery")
    org.client.asCurrentRequest()
    await expect(
      updateRole("admin", { name: "admin", permission: { pos: ["read"] } }),
    ).rejects.toThrow("Built-in roles")
    await expect(deleteRole("member")).rejects.toThrow("Built-in roles")
  })

  it("members can see roles but not make them", async () => {
    const org = await newOrgOwner("Bakery")
    const m = await addMember(org, "member")
    m.client.asCurrentRequest()
    expect((await listRoles(org.orgId)).length).toBeGreaterThan(3)
    await expect(createRole({ name: "mine", permission: { pos: ["read"] } })).rejects.toThrow(
      "Forbidden",
    )
  })
})

describe("nobody hands out more access than they have", () => {
  it("an admin can't make a role with billing changes, or edit one an owner made", async () => {
    const org = await newOrgOwner("Bakery")
    org.client.asCurrentRequest()
    await createRole({
      name: "finance",
      permission: { billing: ["read", "update"], invoice: ["read"] },
    })

    const admin = await addMember(org, "admin")
    admin.client.asCurrentRequest()
    await expect(
      createRole({ name: "biller", permission: { billing: ["update"] } }),
    ).rejects.toThrow("access you have yourself")
    await expect(
      updateRole("finance", { name: "finance", permission: { invoice: ["read"] } }),
    ).rejects.toThrow("access you have yourself")
    await expect(deleteRole("finance")).rejects.toThrow("access you have yourself")
    // But anything within an admin's own access is fine.
    await createRole({ name: "runner", permission: { order: ["read", "fulfill"] } })
  })

  it("someone who can change roles can only give roles within their own access", async () => {
    const org = await newOrgOwner("Bakery")
    org.client.asCurrentRequest()
    await createRole({
      name: "lead",
      permission: { member: ["update"], invitation: ["create"], pos: ["read", "sell"] },
    })
    await createRole({ name: "seller", permission: { pos: ["read", "sell"] } })
    const lead = await addMember(org, "lead")
    const other = await addMember(org, "member")

    // Cashier also checks people in, takes orders etc. – more than a lead has.
    const tooMuch = await lead.client.call("/organization/invite-member", {
      email: "x@example.test",
      role: "cashier",
    })
    expect(isDenied(tooMuch.status)).toBe(true)
    const promote = await lead.client.call("/organization/update-member-role", {
      memberId: other.memberId,
      role: "admin",
    })
    expect(isDenied(promote.status)).toBe(true)

    const fine = await lead.client.call("/organization/update-member-role", {
      memberId: other.memberId,
      role: "seller",
    })
    expect(fine.status).toBe(200)

    lead.client.asCurrentRequest()
    expect((await grantableRoles(org.orgId, lead.id)).map((r) => r.name)).toEqual([
      "lead",
      "seller",
    ])
  })
})
