import "server-only"
import { today } from "@templates/core"
import { MODULE_PAGES, MODULES, type ModuleKey } from "@templates/core/modules"
import { db } from "@templates/db"
import { aiSettings, aiUsage, user } from "@templates/db/schema"
import { scopedAccess } from "@templates/db/scope"
import { getFeatures, isOrgOwner } from "@templates/features"
import { inventorySummary } from "@templates/inventory"
import { invoiceSummary } from "@templates/invoicing"
import { salesSummary } from "@templates/pos"
import { parseRange, type RangePreset } from "@templates/reports"
import { myTaskCounts } from "@templates/tasks"
import { and, eq, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { moduleMetrics } from "@/config/dashboard"
import { IntegrationError } from "../integrations/registry"
import { generate, providers } from "./provider"
import { type AiAccess, access, type Desk } from "./settings"

const request = z.object({
  revision: z.uuid(),
  mode: z.enum(["ask", "insights", "draft"]),
  module: z.union([z.literal("all"), z.enum(MODULES)]),
  range: z.enum(["7d", "30d", "90d"]),
  question: z.string().trim().min(1).max(800),
})
type Source = {
  module: ModuleKey
  href: string
  label: string
  value: number
  previous: number | null
  current: boolean
}
async function evidence(ctx: Desk, modules: ModuleKey[], preset: RangePreset) {
  const range = parseRange(preset)
  const pages = Object.values(MODULE_PAGES).filter(
    (p) => modules.includes(p.feature) && ctx.allowed.includes(p.href),
  )
  const allowed: string[] = pages.map((p) => p.href)
  if (modules.includes("hr") && ctx.allowed.includes("/hr/time")) allowed.push("/hr/time")
  const metrics = moduleMetrics({ ...ctx, allowed })
  const sources: Source[] = await Promise.all(
    metrics.map(async (m) => {
      const key =
        m.id === "sales" || m.id === "shifts" ? "pos" : m.id === "movements" ? "inventory" : m.id
      const page = MODULE_PAGES[key as keyof typeof MODULE_PAGES]
      if (!pages.includes(page)) throw new IntegrationError("This source is unavailable.")
      const { value, previous } = await m.compute(ctx.orgId, range)
      return {
        module: page.feature,
        href: page.href,
        label: m.label,
        value,
        previous,
        current: false,
      }
    }),
  )
  const current = (
    key: "inventory" | "tasks" | "pos" | "invoicing",
    label: string,
    value: number,
  ) => {
    sources.push({
      module: key,
      href: MODULE_PAGES[key].href,
      label,
      value,
      previous: null,
      current: true,
    })
  }
  const tz = ctx.features.business.timeZone
  if (allowed.includes("/inventory")) {
    const stock = await inventorySummary(ctx)
    current("inventory", "Low-stock products", stock.low)
    current("inventory", "Out-of-stock products", stock.out)
  }
  if (allowed.includes("/tasks")) {
    const mine = await myTaskCounts(ctx, ctx.user.id, tz)
    current("tasks", "My overdue tasks", mine.overdue)
    current("tasks", "My open tasks due today", mine.dueToday)
  }
  if (allowed.includes("/invoices")) {
    const invoices = await invoiceSummary(ctx, today(tz))
    current(
      "invoicing",
      "Unpaid overdue invoices",
      invoices.overdue.reduce((sum, item) => sum + item.n, 0),
    )
  }
  if (allowed.includes("/pos")) {
    const sales = await salesSummary(ctx)
    if (/^[A-Z]{3}$/.test(sales.currency)) {
      current("pos", "Today’s net sales (" + sales.currency + ")", sales.netCents / 100)
      current("pos", "Today’s refunds (" + sales.currency + ")", sales.refundsCents / 100)
    }
  }
  return sources
}
type Attempt = {
  mode: "ask" | "insights" | "draft" | "brief"
  question: string
  range: RangePreset
}
async function run(ctx: Desk, grant: AiAccess, sources: Source[], input: Attempt) {
  const provider = providers(ctx.orgId).find((p) => p.ref === grant.provider)
  if (!provider || !sources.length)
    throw new IntegrationError("No accessible measurements. Refresh and try again.")
  const modules = [...new Set(sources.map((s) => s.module))]
  const payload = JSON.stringify({
    question: input.question,
    period:
      "Last " +
      input.range +
      " including today UTC vs preceding equal period. Current snapshots are as of now; today in snapshots is the business day.",
    measurements: sources.map(({ label, value, previous, current }) => ({
      label,
      value,
      previous,
      current,
    })),
  })
  const [run] = await db
    .insert(aiUsage)
    .values({
      orgId: ctx.orgId,
      actorId: ctx.user.id,
      provider: provider.ref,
      revision: grant.revision,
      modules,
      mode: input.mode,
      cents: provider.cents,
    })
    .returning({ id: aiUsage.id })
    .catch((e: unknown) => {
      const cause = e instanceof Error ? e.cause : null
      if (cause instanceof Error && cause.message.includes("AI monthly limit"))
        throw new IntegrationError("This business has reached its monthly AI limit.")
      throw new IntegrationError(
        "AI access changed or the request was already processed. Refresh and try again.",
      )
    })
  if (!run) throw new IntegrationError("Unable to reserve AI usage.")
  const where = and(eq(aiUsage.id, run.id), eq(aiUsage.orgId, ctx.orgId))
  const result = await generate(provider, input.mode, payload).catch(async (e) => {
    await db.update(aiUsage).set({ status: "failed" }).where(where)
    throw e
  })
  await db
    .update(aiUsage)
    .set({
      status: "done",
      tokens: result.tokens,
      brief: input.mode === "brief" ? result.text : null,
    })
    .where(where)
  return { text: result.text, sources, range: input.range, mode: input.mode }
}
export async function answer(ctx: Desk, raw: unknown) {
  const parsed = request.safeParse(raw)
  if (!parsed.success)
    throw new IntegrationError("Enter a question up to 800 characters and choose a source.")
  const input = parsed.data
  const grant = await access(ctx)
  if (
    !grant ||
    grant.revision !== input.revision ||
    (input.module !== "all" && !grant.modules.includes(input.module))
  )
    throw new IntegrationError("AI access changed. Refresh and try again.")
  const sources = await evidence(
    ctx,
    input.module === "all" ? grant.modules : [input.module],
    input.range,
  )
  return run(ctx, grant, sources, input)
}
export type Answer = Awaited<ReturnType<typeof answer>>

// Only a current full owner may run unattended reports. No end-user session
// is available in cron, so never infer broader site rights from that role.
export async function runBriefs() {
  const counts = { completed: 0, failed: 0, skipped: 0 }
  if (!process.env.COREDESK_AI_PROVIDERS || process.env.COREDESK_AI_PROVIDERS.trim() === "[]")
    return counts
  const rows = await db
    .select({ settings: aiSettings, user: { id: user.id, email: user.email, name: user.name } })
    .from(aiSettings)
    .innerJoin(user, eq(user.id, aiSettings.updatedBy))
    .where(
      and(
        eq(aiSettings.enabled, true),
        ne(aiSettings.schedule, "off"),
        sql`not business_paused(${aiSettings.orgId})`,
        sql`not exists (select from ai_usage where org_id=${aiSettings.orgId} and scheduled_day=(now() at time zone 'UTC')::date)`,
      ),
    )
    .orderBy(aiSettings.orgId)
  async function processBrief({ settings, user }: (typeof rows)[number]) {
    try {
      const ctx = { orgId: settings.orgId, user }
      if (!(await isOrgOwner(ctx)) || (await scopedAccess(ctx, "inventory.read")).scoped) {
        counts.skipped++
        return
      }
      const desk = {
        ...ctx,
        features: await getFeatures(ctx.orgId),
        allowed: [...Object.values(MODULE_PAGES).map((p) => p.href), "/hr/time"],
      }
      const grant = await access(desk)
      const stock = settings.schedule === "stock"
      if (
        !grant ||
        grant.revision !== settings.revision ||
        (stock && !grant.modules.includes("inventory"))
      ) {
        counts.skipped++
        return
      }
      const sources = await evidence(desk, stock ? ["inventory"] : grant.modules, "7d")
      if (stock && !sources.some((s) => s.current && s.value > 0)) {
        counts.skipped++
        return
      }
      await run(desk, grant, sources, {
        mode: "brief",
        range: "7d",
        question: stock
          ? "Summarize stock risks and suggest checks."
          : "Prepare a short daily owner brief.",
      })
      counts.completed++
    } catch {
      counts.failed++
    }
  }
  // Bound concurrency without silently omitting organizations on a daily cron.
  for (let i = 0; i < rows.length; i += 3) await Promise.all(rows.slice(i, i + 3).map(processBrief))
  return counts
}
