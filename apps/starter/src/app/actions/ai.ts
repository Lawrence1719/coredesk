"use server"
import { requireOrg } from "@templates/auth/guards"
import { answer } from "@/lib/ai/service"
import { configure } from "@/lib/ai/settings"
import { deskAccess } from "@/lib/desk-access"
import { IntegrationError } from "@/lib/integrations/registry"

async function attempt<T>(
  expected: string,
  fn: (ctx: Awaited<ReturnType<typeof requireOrg>>) => Promise<T>,
) {
  const ctx = await requireOrg()
  if (ctx.orgId !== expected)
    return { ok: false as const, error: "Active business changed. Refresh and try again." }
  try {
    return { ok: true as const, data: await fn(ctx) }
  } catch (e) {
    return {
      ok: false as const,
      error:
        e instanceof IntegrationError
          ? e.message
          : "Unable to complete the AI request. Refresh and try again.",
    }
  }
}
export async function askAction(orgId: string, input: unknown) {
  return attempt(orgId, async () => answer(await deskAccess(), input))
}
export async function configureAIAction(orgId: string, input: unknown) {
  return attempt(orgId, (ctx) => configure(ctx, input))
}
