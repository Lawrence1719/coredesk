import "server-only"

import { CURRENCIES } from "@templates/core"
import { MODULES, planModules, planPreset } from "@templates/core/modules"
import { db } from "@templates/db"
import { auditLog, orgFeatures } from "@templates/db/schema"
import { eq, sql } from "drizzle-orm"
import { z } from "zod"

import {
  FEATURE_DEFAULTS,
  type Features,
  type FeaturesPatch,
  featuresSchema,
  type ModuleKey,
  mergeFeatures,
  parsePatch,
} from "./definitions"

export * from "./definitions"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export class FeaturesError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}

// Host capabilities are an upper bound, never an organization preference.
// Do not persist the mask: installing a module later must not overwrite stored choices.
const selection = process.env.TEMPLATES_MODULES
const preset = process.env.TEMPLATES_PRESET
if (selection !== undefined && preset !== undefined)
  throw new Error("Set TEMPLATES_MODULES or TEMPLATES_PRESET, not both.")
const available =
  selection === undefined
    ? preset === undefined
      ? null
      : planPreset(preset).modules
    : planModules(
        selection
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ).modules
export const installedModules = MODULES.filter((key) => !available || available[key])
function effective(features: Features) {
  if (available) for (const key of MODULES) if (!available[key]) features.modules[key] = false
  return features
}

/** The business's features: its stored choices over the defaults. */
export async function getFeatures(orgId: string, t: Tx | typeof db = db): Promise<Features> {
  const [row] = await t
    .select({ settings: orgFeatures.settings })
    .from(orgFeatures)
    .where(eq(orgFeatures.orgId, orgId))
  return effective(mergeFeatures(FEATURE_DEFAULTS, row?.settings))
}

export async function moduleEnabled(orgId: string, key: ModuleKey) {
  return (await getFeatures(orgId)).modules[key]
}

/**
 * Changes some features and keeps the rest. Stores the merged result, so
 * removed options drop out over time. Row-locked, so two admins saving
 * different switches at once both stick.
 */
export async function setFeatures(
  ctx: { orgId: string; user: { id: string } },
  patch: unknown,
): Promise<Features> {
  const p = parsePatch(patch)
  if (!p) throw new FeaturesError("Those settings aren't valid.")
  if (available && MODULES.some((key) => p.modules?.[key] && !available[key]))
    throw new FeaturesError("That module is not installed.", 409)
  return db.transaction(async (tx) => {
    const current = await lockFeatures(tx, ctx.orgId)
    const next = mergeFeatures(FEATURE_DEFAULTS, apply(current, p))
    await saveFeatures(tx, ctx, next)
    return effective(next)
  })
}

async function lockFeatures(tx: Tx, orgId: string) {
  await tx
    .insert(orgFeatures)
    .values({ orgId, settings: {} })
    .onConflictDoNothing({ target: orgFeatures.orgId })
  const [row] = await tx
    .select({ settings: orgFeatures.settings })
    .from(orgFeatures)
    .where(eq(orgFeatures.orgId, orgId))
    .for("update")
  return mergeFeatures(FEATURE_DEFAULTS, row?.settings)
}

async function saveFeatures(tx: Tx, ctx: { orgId: string; user: { id: string } }, next: Features) {
  try {
    await tx
      .update(orgFeatures)
      .set({ settings: sql`${JSON.stringify(next)}::jsonb`, updatedBy: ctx.user.id })
      .where(eq(orgFeatures.orgId, ctx.orgId))
  } catch (error) {
    const cause = error instanceof Error ? error.cause : null
    if (
      cause &&
      typeof cause === "object" &&
      "constraint_name" in cause &&
      cause.constraint_name === "retail_review_shutdown"
    )
      throw new FeaturesError(
        "Resolve open refunds and stock counts before disabling this module.",
        409,
      )
    if (
      cause &&
      typeof cause === "object" &&
      "constraint_name" in cause &&
      cause.constraint_name === "pos_open_shift_shutdown"
    ) {
      throw new FeaturesError("Close all open shifts before disabling POS.", 409)
    }
    throw error
  }
}

function apply(current: Features, patch: FeaturesPatch): Features {
  const out = structuredClone(current) as Record<string, Record<string, unknown>>
  for (const [group, values] of Object.entries(patch)) {
    if (!values) continue
    out[group] = { ...out[group], ...values }
  }
  return out as Features
}

const keys = z
  .array(z.enum(MODULES))
  .max(MODULES.length)
  .refine((list) => new Set(list).size === list.length)
const moduleRequest = z.strictObject({
  orgId: z.string(),
  available: keys,
  before: keys,
  selected: keys,
})

/** Preview without writing. For apply, lock the unmasked row first and run the
 * same checks again, so a policy edit or a second admin cannot be overwritten. */
export async function changeModules(
  ctx: { orgId: string; user: { id: string; name: string; email: string } },
  input: unknown,
  mode: "review" | "apply",
) {
  const parsed = moduleRequest.safeParse(input)
  if (!parsed.success) throw new FeaturesError("Check your module selection.")
  const { orgId, available: host, before, selected } = parsed.data
  if (
    orgId !== ctx.orgId ||
    host.length !== installedModules.length ||
    installedModules.some((k) => !host.includes(k))
  )
    throw new FeaturesError("This business or installation has changed. Reload Modules.", 409)
  if ([...selected, ...before].some((k) => !installedModules.includes(k)))
    throw new FeaturesError("That module is not installed.", 409)
  return db.transaction(async (tx) => {
    const current = mode === "apply" ? await lockFeatures(tx, orgId) : await getFeatures(orgId, tx)
    if (installedModules.some((k) => current.modules[k] !== before.includes(k)))
      throw new FeaturesError(
        "Another administrator changed the selection. Reload Modules and review again.",
        409,
      )
    const disabled = before.filter((k) => !selected.includes(k))
    const enabled = selected.filter((k) => !before.includes(k))
    if (!disabled.length && !enabled.length) throw new FeaturesError("Choose at least one change.")
    const blockers = await shutdownBlockers(tx, orgId, disabled, selected)
    if (mode === "review") return blockers
    if (blockers.length) throw new FeaturesError(blockers.join(" "), 409)
    for (const k of installedModules) current.modules[k] = selected.includes(k)
    await saveFeatures(tx, ctx, current)
    await tx.insert(auditLog).values({
      orgId,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      actorEmail: ctx.user.email,
      action: "modules.changed",
      targetType: "organization",
      targetId: orgId,
      summary: `Changed business modules: ${enabled.length} enabled, ${disabled.length} disabled.`,
      metadata: { enabled, disabled },
    })
    return []
  })
}

async function shutdownBlockers(
  tx: Tx,
  orgId: string,
  disabled: ModuleKey[],
  selected: ModuleKey[],
) {
  const pos = disabled.includes("pos")
  const inventory = disabled.includes("inventory")
  const blockers: string[] = []
  if (disabled.includes("hr") && selected.includes("pos")) {
    const [clock] = await tx.execute(
      sql`select 1 from pos_settings where org_id=${orgId} and require_clock_in`,
    )
    if (clock)
      blockers.push(
        "Turn off required clock-in in POS settings before disabling Staff, or keep Staff on.",
      )
  }
  if (!pos && !inventory) return blockers
  if (installedModules.includes("pos")) {
    const [open] =
      await tx.execute(sql`select 1 from pos_shift s join pos_register r on r.org_id=s.org_id and r.id=s.register_id
    where s.org_id=${orgId} and s.status='open' and (${pos} or r.location_id is not null) limit 1`)
    if (open)
      blockers.push(
        pos
          ? "Close all open shifts before turning off Point of sale."
          : "Close shifts linked to a stock location before turning off Inventory.",
      )
  }
  const [review] = await tx.execute(sql`select 1 from approval_request where org_id=${orgId}
   and status in ('pending','approved') and executed_at is null and retail_payload is not null
   and ((${pos} and doc_type='pos_refund') or (${inventory} and (doc_type='stock_variance' or retail_payload->>'restocked'='true'))) limit 1`)
  if (review)
    blockers.push("Complete or cancel outstanding refund or stock count requests in Inbox.")
  return blockers
}

export async function isOrgOwner(
  ctx: { orgId: string; user: { id: string } },
  t: Tx | typeof db = db,
) {
  const rows = await t.execute(
    sql`select id from member where organization_id=${ctx.orgId} and user_id=${ctx.user.id} and 'owner'=any(string_to_array(replace(role,' ',''),',')) ${t === db ? sql`` : sql`for share`}`,
  )
  return rows.length > 0
}

// A review of access for a stockroom is not a review of access to payroll.
export function teamReviewKey(f: Features) {
  return "team:" + MODULES.filter((k) => f.modules[k]).join(",")
}

// Compare only inputs that affect the guide; a policy edit must not be lost.
export function setupVersion(f: Features) {
  return JSON.stringify([
    MODULES.filter((k) => f.modules[k]),
    f.business.currency,
    f.business.timeZone,
    f.setup.reviewed,
  ])
}

export async function saveSetupReview(
  ctx: { orgId: string; user: { id: string; name: string; email: string } },
  version: string,
  step: Exclude<ModuleKey, "inventory" | "pos"> | "business" | "team",
  values: Record<string, string>,
  reopen: boolean,
) {
  return db.transaction(async (tx) => {
    if (!(await isOrgOwner(ctx, tx))) throw new FeaturesError("Only owners can manage setup.", 403)
    const current = await lockFeatures(tx, ctx.orgId)
    const live = effective(structuredClone(current))
    if (
      setupVersion(live) !== version ||
      !MODULES.some((k) => live.modules[k]) ||
      (step !== "business" && step !== "team" && !live.modules[step])
    )
      throw new FeaturesError("Setup changed. Reload before continuing.", 409)
    if (step === "business" && !reopen) {
      const business = featuresSchema.shape.business
        .extend({ currency: z.enum(CURRENCIES) })
        .safeParse(values)
      if (!business.success)
        throw new FeaturesError(
          "Choose a currency and enter a valid time zone, such as Asia/Manila.",
        )
      current.business = business.data
    }
    const key = step === "team" ? teamReviewKey(live) : step
    const reviewed = new Set(
      current.setup.reviewed.filter((id) => step !== "team" || !id.startsWith("team:")),
    )
    if (reopen) reviewed.delete(key)
    else reviewed.add(key)
    current.setup.reviewed = [...reviewed]
    await saveFeatures(tx, ctx, current)
    await tx.insert(auditLog).values({
      orgId: ctx.orgId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      actorName: ctx.user.name,
      action: reopen ? "setup.reopened" : "setup.reviewed",
      summary: `${reopen ? "Reopened" : "Reviewed"} business setup: ${step}`,
      targetType: "organization",
      targetId: ctx.orgId,
      metadata: { step, ...(step === "business" ? current.business : {}) },
    })
  })
}
