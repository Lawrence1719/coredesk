/**
 * Create a fresh, deliberately public workspace. Never attach a visitor to an
 * existing business. The only credential belongs to the existing owner.
 */
import { randomUUID } from "node:crypto"
import { demoEmail, demoPermissions, demoRole } from "@templates/auth/demo-policy"
import { eq } from "drizzle-orm"

const email = process.argv
  .slice(2)
  .find((arg) => arg.includes("@"))
  ?.trim()
  .toLowerCase()
if (!email || !process.env.DATABASE_URL) {
  throw new Error("Supply DATABASE_URL explicitly and pass the demo owner's email.")
}
const { db } = await import("@templates/db")
const { member, organization, organizationRole, user, account } = await import(
  "@templates/db/schema"
)
const [owner] = await db
  .select({ id: user.id })
  .from(user)
  .innerJoin(account, eq(account.userId, user.id))
  .where(eq(user.email, email))
if (!owner) throw new Error("Sign up the demo owner first.")

const id = randomUUID()
const createdAt = new Date()
await db.transaction(async (tx) => {
  const [guest] = await tx
    .insert(user)
    .values({
      name: "Demo Visitor",
      email: demoEmail,
      emailVerified: false,
    })
    .onConflictDoNothing()
    .returning({ id: user.id })
  if (!guest) throw new Error("Visitor already exists. No workspace was created or changed.")
  await tx.insert(organization).values({
    id,
    name: "CoreDesk Demo",
    slug: `public-demo-${id}`,
    createdAt,
  })
  await tx.insert(organizationRole).values({
    organizationId: id,
    role: demoRole,
    permission: demoPermissions,
    description: "Shared public demo. Changing this role disables visitor access.",
  })
  await tx.insert(member).values([
    { organizationId: id, userId: owner.id, role: "owner", createdAt },
    { organizationId: id, userId: guest.id, role: demoRole, createdAt },
  ])
})
console.info(`COREDESK_DEMO_ORG_ID=${id}`)
process.exit(0)
