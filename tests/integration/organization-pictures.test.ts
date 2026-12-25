import { existsSync } from "node:fs"
import { organizationPicture, organizationPictures } from "@templates/auth/organization-pictures"
import { expect, it } from "vitest"
import { addMember, isDenied, newOrgOwner } from "../setup/client"

it("ships every selectable picture and falls back to the initial for unknown values", () => {
  for (const picture of organizationPictures) {
    expect(organizationPicture(picture.src)).toBe(picture)
    expect(existsSync(new URL(`../../apps/starter/public${picture.src}`, import.meta.url))).toBe(
      true,
    )
  }
  expect(organizationPicture(null)).toBeUndefined()
  expect(organizationPicture("https://example.test/logo.png")).toBeUndefined()
})

it("shares the picture with members, preserves it on rename and lets the owner reset it", async () => {
  const owner = await newOrgOwner()
  const member = await addMember(owner, "member")
  const logo = organizationPictures[0].src
  const update = (data: { logo?: string | null; name?: string }) =>
    owner.client.call("/organization/update", { organizationId: owner.orgId, data })
  expect((await update({ logo })).status).toBe(200)
  const denied = await member.client.call("/organization/update", { data: { logo: null } })
  expect(isDenied(denied.status)).toBe(true)
  expect((await update({ name: "New name" })).status).toBe(200)
  expect((await member.client.call("/organization/list")).data).toMatchObject([
    { id: owner.orgId, name: "New name", logo },
  ])
  expect((await update({ logo: null })).status).toBe(200)
  expect((await member.client.call("/organization/get-full-organization")).data.logo).toBeNull()
})

it("rejects unlisted pictures on creation and update, and enforces organization scope", async () => {
  const owner = await newOrgOwner()
  const other = await newOrgOwner()
  const logo = "https://example.test/photo.webp"
  const create = await owner.client.call("/organization/create", {
    name: "Another",
    slug: `another-${owner.id}`,
    logo,
  })
  expect(create.status).toBe(400)
  expect((await owner.client.call("/organization/update", { data: { logo } })).status).toBe(400)
  const denied = await owner.client.call("/organization/update", {
    organizationId: other.orgId,
    data: { logo: organizationPictures[0].src },
  })
  expect(denied.status).toBe(400)
  expect(denied.data.code).toBe("USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION")
  expect((await other.client.call("/organization/get-full-organization")).data.logo).toBeNull()
})
