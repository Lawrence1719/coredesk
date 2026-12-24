import { db } from "@templates/db"
import { account, member, organization, organizationRole, user } from "@templates/db/schema"
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api"
import { setSessionCookie } from "better-auth/cookies"
import { and, eq } from "drizzle-orm"
import { z } from "zod"

import { demoEmail, demoPermissions, demoRole } from "./demo-policy"

export const demoOrgId = z.uuid().optional().parse(process.env.COREDESK_DEMO_ORG_ID)

// Only the purpose-built passwordless visitor, never an owner selected by email,
// a client-provided account, or a user who also belongs to another workspace.
export async function eligibleVisitor() {
  if (!demoOrgId || process.env.RESEND_API_KEY) return null
  const rows = await db
    .select({
      visitor: user,
      orgId: member.organizationId,
      role: member.role,
      credential: account.id,
      permission: organizationRole.permission,
      slug: organization.slug,
    })
    .from(user)
    .innerJoin(member, eq(member.userId, user.id))
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .leftJoin(account, eq(account.userId, user.id))
    .leftJoin(
      organizationRole,
      and(
        eq(organizationRole.organizationId, member.organizationId),
        eq(organizationRole.role, demoRole),
      ),
    )
    .where(eq(user.email, demoEmail))
    .limit(2)
  const [row] = rows
  if (
    !row ||
    rows.length !== 1 ||
    row.credential ||
    row.permission !== demoPermissions ||
    row.role !== demoRole ||
    row.orgId !== demoOrgId ||
    row.slug !== `public-demo-${demoOrgId}`
  )
    return null
  return row.visitor
}

export const demoPlugin = {
  id: "coredesk-demo",
  endpoints: {
    signInDemo: createAuthEndpoint(
      "/sign-in/demo",
      {
        method: "POST",
        body: z.object({}).strict(),
      },
      async (ctx) => {
        if (
          !demoOrgId ||
          ctx.headers?.get("origin") !== new URL(ctx.context.baseURL).origin ||
          (await getSessionFromCtx(ctx))
        )
          throw new APIError("FORBIDDEN")
        const guest = await eligibleVisitor()
        if (!guest) throw new APIError("FORBIDDEN")
        const session = await ctx.context.internalAdapter.createSession(
          guest.id,
          true,
          {
            activeOrganizationId: demoOrgId,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
          true,
        )
        if (!session) throw new APIError("INTERNAL_SERVER_ERROR")
        await setSessionCookie(ctx, { session, user: guest }, true)
        return ctx.json({ success: true })
      },
    ),
  },
}

// Protect direct HTTP calls too: a shared visitor must not enumerate sessions,
// add credentials, change identities, join another business or edit memberships.
export const guardDemo = createAuthMiddleware(async (ctx) => {
  if (
    !demoOrgId ||
    !ctx.request ||
    ctx.path === "/get-session" ||
    ctx.path === "/sign-out" ||
    ctx.path === "/sign-in/demo"
  )
    return
  const current = await getSessionFromCtx(ctx)
  if (current?.user.email === demoEmail) throw new APIError("FORBIDDEN")
})
