import "server-only"
import { demoEmail } from "@templates/auth"
import { listRoles } from "@templates/auth/roles"
import { MODULE_PAGES, MODULES } from "@templates/core/modules"
import { db } from "@templates/db"
import { auditLog, member, aiSettings as settings, aiUsage as usage } from "@templates/db/schema"
import { scopedAccess } from "@templates/db/scope"
import { getFeatures } from "@templates/features"
import { and, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { type Actor, assertOwner, IntegrationError } from "../integrations/registry"
import { providers } from "./provider"

export type Desk = Actor & { allowed: string[]; features: Awaited<ReturnType<typeof getFeatures>> }
async function options(orgId: string) {
  const [features, roles] = await Promise.all([getFeatures(orgId), listRoles(orgId)])
  return {
    modules: MODULES.filter((k) => features.modules[k]),
    roles: roles
      .filter((r) => r.name !== "demo-visitor")
      .map(({ name, label }) => ({ name, label })),
    providers: providers(orgId).map(({ ref, kind, model, id, cents }) => ({
      ref,
      kind,
      model,
      id,
      cents,
    })),
  }
}
export async function access(ctx: Desk) {
  const available = providers(ctx.orgId)
  if (ctx.user.email === demoEmail || !available.length) return null
  const [row] = await db
    .select({ config: settings, role: member.role })
    .from(settings)
    .innerJoin(
      member,
      and(eq(member.organizationId, settings.orgId), eq(member.userId, ctx.user.id)),
    )
    .where(and(eq(settings.orgId, ctx.orgId), eq(settings.enabled, true)))
  if (!row || !row.role.split(",").some((r) => row.config.roles.includes(r.trim()))) return null
  const provider = available.find((p) => p.ref === row.config.provider)
  if (!provider) return null
  const modules = MODULES.filter(
    (k) =>
      row.config.modules.includes(k) &&
      ctx.features.modules[k] &&
      Object.values(MODULE_PAGES).some((p) => p.feature === k && ctx.allowed.includes(p.href)),
  )
  if (!modules.length) return null
  return {
    modules,
    revision: row.config.revision,
    provider: provider.ref,
    kind: provider.kind,
    model: provider.model,
    cents: provider.cents,
  }
}
export type AiAccess = NonNullable<Awaited<ReturnType<typeof access>>>
export async function aiPanel(ctx: Actor) {
  await assertOwner(ctx)
  const { orgId } = ctx
  const where = eq(usage.orgId, orgId)
  const [choices, [config], history, [month], [report]] = await Promise.all([
    options(orgId),
    db.select().from(settings).where(eq(settings.orgId, orgId)),
    db
      .select({
        id: usage.id,
        mode: usage.mode,
        provider: usage.provider,
        at: usage.at,
        tokens: usage.tokens,
        cents: usage.cents,
        status: usage.status,
        modules: usage.modules,
      })
      .from(usage)
      .where(where)
      .orderBy(desc(usage.at))
      .limit(30),
    db
      .select({
        calls: sql<number>`count(*)::int`,
        cents: sql<number>`coalesce(sum(${usage.cents}),0)::int`,
      })
      .from(usage)
      .where(and(where, sql`${usage.at}>=date_trunc('month',now(),'UTC')`)),
    db
      .select({ at: usage.at, text: usage.brief, modules: usage.modules, revision: usage.revision })
      .from(usage)
      .where(
        and(
          where,
          eq(usage.actorId, ctx.user.id),
          eq(usage.mode, "brief"),
          eq(usage.status, "done"),
        ),
      )
      .orderBy(desc(usage.at))
      .limit(1),
  ])
  const brief =
    config?.enabled &&
    report?.revision === config.revision &&
    report.modules.every((k) => choices.modules.some((m) => m === k)) &&
    !(await scopedAccess(ctx, "inventory.read")).scoped
      ? { at: report.at, text: report.text }
      : null
  return { ...choices, orgId, config: config ?? null, month, history, brief }
}
export type AiPanel = Awaited<ReturnType<typeof aiPanel>>
const schema = z.object({
  revision: z.uuid().nullable(),
  enabled: z.boolean(),
  provider: z.string().max(200),
  modules: z.array(z.enum(MODULES)).max(MODULES.length),
  roles: z.array(z.string().max(100)).max(200),
  requestLimit: z.int().min(1).max(100000),
  budgetCents: z.int().min(1).max(1000000),
  schedule: z.enum(["off", "daily", "stock"]),
})
export async function configure(ctx: Actor, raw: unknown) {
  await assertOwner(ctx)
  const parsed = schema.safeParse(raw)
  if (!parsed.success)
    throw new IntegrationError("Check the request and budget limits and selected options.")
  const { revision, ...values } = parsed.data
  const { orgId } = ctx
  if (values.enabled) {
    const opts = await options(orgId)
    const provider = opts.providers.find((p) => p.ref === values.provider)
    if (!provider) throw new IntegrationError("Choose a configured provider.")
    if (provider.cents > values.budgetCents)
      throw new IntegrationError("Budget must cover at least one request.")
    if (
      !values.roles.includes("owner") ||
      values.roles.some((k) => !opts.roles.some((r) => r.name === k))
    )
      throw new IntegrationError("Choose valid roles, including Owner.")
    if (!values.modules.length || values.modules.some((k) => !opts.modules.includes(k)))
      throw new IntegrationError("Choose at least one enabled module.")
    if (values.schedule === "stock" && !values.modules.includes("inventory"))
      throw new IntegrationError("Select Inventory for low-stock briefs.")
  } else {
    values.schedule = "off"
    values.provider = ""
    values.roles = ["owner"]
    values.modules = []
  }
  await db.transaction(async (tx) => {
    await assertOwner(ctx, tx)
    const row = { ...values, updatedBy: ctx.user.id }
    const changed = revision
      ? await tx
          .update(settings)
          .set(row)
          .where(and(eq(settings.orgId, orgId), eq(settings.revision, revision)))
          .returning()
      : await tx
          .insert(settings)
          .values({ orgId, ...row })
          .onConflictDoNothing()
          .returning()
    if (!changed.length) throw new IntegrationError("AI settings changed. Refresh and try again.")
    await tx.insert(auditLog).values({
      orgId,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      actorEmail: ctx.user.email,
      action: "ai.settings",
      targetType: "ai_settings",
      targetId: orgId,
      summary: values.enabled
        ? "Configured CoreDesk AI: " +
          values.modules.join(", ") +
          "; " +
          values.schedule +
          " schedule."
        : "Disabled CoreDesk AI.",
    })
  })
}
