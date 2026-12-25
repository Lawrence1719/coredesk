import { db } from "@templates/db"
import * as schema from "@templates/db/schema"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { nextCookies } from "better-auth/next-js"
import { organization } from "better-auth/plugins"
import { eq } from "drizzle-orm"

import { auditHooks, type GetSession, leaveAuditHook } from "./audit-hooks"
import { demoOrgId, demoPlugin, guardDemo } from "./demo"
import { env } from "./env"
import { combineHooks, notificationHooks, sendInvitationEmail } from "./notification-hooks"
import { organizationPicture } from "./organization-pictures"
import { ac, roles } from "./permissions"
import { roleHooks } from "./role-hooks"

// Defined before `auth` so its type doesn't depend on itself; only called at request time.
const getSessionLazy: GetSession = (h) => auth.api.getSession({ headers: h })

async function validatePicture({ organization }: { organization: { logo?: string | null } }) {
  if (organization.logo != null && !organizationPicture(organization.logo)) {
    throw new APIError("BAD_REQUEST", { message: "Choose a built-in organization picture." })
  }
}

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          // A fresh session has no active org. Only choose when membership is unambiguous.
          const memberships = await db
            .select({ orgId: schema.member.organizationId })
            .from(schema.member)
            .where(eq(schema.member.userId, session.userId))
            .limit(2)
          const [only] = memberships
          if (!only || memberships.length !== 1) return
          return { data: { ...session, activeOrganizationId: only.orgId } }
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    disableSignUp: Boolean(demoOrgId),
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh daily while active
    disableSessionRefresh: Boolean(demoOrgId),
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/demo": { window: 60, max: 5 },
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
    },
  },
  hooks: { before: guardDemo, after: leaveAuditHook },
  advanced: {
    database: { generateId: "uuid" },
    // Switching demo mode on or off must not reuse the other mode's sessions.
    ...(demoOrgId ? { cookiePrefix: "coredesk-demo" } : {}),
    // Always enforce CSRF/origin checks (Better Auth skips them when NODE_ENV=test).
    disableOriginCheck: false,
  },
  plugins: [
    organization({
      ac,
      roles,
      creatorRole: "owner",
      // Businesses can make their own roles on top of owner/admin/member (stored in organization_role).
      dynamicAccessControl: { enabled: true, maximumRolesPerOrganization: 50 },
      schema: {
        organizationRole: {
          additionalFields: { description: { type: "string", required: false, input: true } },
        },
      },
      invitationExpiresIn: 60 * 60 * 48, // 48 hours
      // Every org change lands in the audit log.
      organizationHooks: combineHooks(
        { beforeCreateOrganization: validatePicture, beforeUpdateOrganization: validatePicture },
        roleHooks(getSessionLazy),
        auditHooks(getSessionLazy),
        notificationHooks,
      ),
      sendInvitationEmail,
    }),
    ...(demoOrgId ? [demoPlugin] : []),
    nextCookies(), // must stay last
  ],
})

export type Session = typeof auth.$Infer.Session

export { demoOrgId } from "./demo"
export { demoEmail } from "./demo-policy"
export { roles }
