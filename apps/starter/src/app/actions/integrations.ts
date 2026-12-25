"use server"
import { requireOrg } from "@templates/auth/guards"
import { z } from "zod"
import { retry } from "@/lib/integrations/delivery"
import { preview, publish } from "@/lib/integrations/providers"
import { type Actor, connect, IntegrationError, revoke } from "@/lib/integrations/registry"

async function run<T>(orgId: string, fn: (ctx: Actor) => Promise<T>) {
  const ctx = await requireOrg()
  if (ctx.orgId !== orgId)
    return { ok: false as const, error: "Active business changed. Refresh and try again." }
  try {
    return { ok: true as const, data: await fn(ctx) }
  } catch (err) {
    return {
      ok: false as const,
      error:
        err instanceof IntegrationError
          ? err.message
          : "Could not complete this request. Check the connection and refresh.",
    }
  }
}
export async function connectAction(orgId: string, input: unknown) {
  return run(orgId, (ctx) => connect(ctx, input))
}
export async function revokeAction(orgId: string, id: string) {
  return run(orgId, (ctx) => revoke(ctx, z.uuid().parse(id)))
}
export async function retryAction(orgId: string, id: number, attempts: number) {
  return run(orgId, (ctx) =>
    retry(ctx, z.int().positive().parse(id), z.int().positive().parse(attempts)),
  )
}
export async function previewAction(orgId: string, id: string, search: string) {
  return run(orgId, (ctx) => preview(ctx, z.uuid().parse(id), z.string().max(80).parse(search)))
}
export async function publishAction(orgId: string, id: string, recordId: string, reviewed: string) {
  return run(orgId, (ctx) =>
    publish(
      ctx,
      z.uuid().parse(id),
      z.uuid().parse(recordId),
      z.string().length(64).parse(reviewed),
    ),
  )
}
