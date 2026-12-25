import "server-only"
import { z } from "zod"

// Only operators can supply network destinations. Never use a user-supplied URL or follow redirects.
const id = z.string().regex(/^[\w .-]{1,64}$/)
const base = z.object({ orgId: z.uuid(), id })
const https = z.url({ protocol: /^https$/ }).refine((v) => {
  const u = new URL(v)
  return !u.username && !u.password && !u.hash
})
const google = base.extend({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  refreshToken: z.string().min(1),
})
const targets = z.array(
  z.discriminatedUnion("kind", [
    google.extend({ kind: z.literal("contacts") }),
    google.extend({ kind: z.literal("calendar"), calendarId: z.string().min(1) }),
    base.extend({ kind: z.literal("stripe"), key: z.string().regex(/^rk_(test|live)_/) }),
    base.extend({ kind: z.literal("webhook"), url: https, secret: z.string().min(32) }),
    base.extend({
      kind: z.literal("slack"),
      url: https.refine((v) => new URL(v).origin === "https://hooks.slack.com"),
    }),
    base.extend({ kind: z.literal("email"), to: z.email() }),
  ]),
)
export type Target = z.infer<typeof targets>[number]

export function destinations(orgId: string): Target[] {
  try {
    const values = targets
      .parse(JSON.parse(process.env.COREDESK_INTEGRATIONS ?? "[]"))
      .filter((t) => t.orgId === orgId)
    return values.filter(
      (t) =>
        (t.kind !== "email" || !!process.env.RESEND_API_KEY) &&
        values.filter((v) => v.kind === t.kind && v.id === t.id).length === 1,
    )
  } catch {
    return []
  }
}
