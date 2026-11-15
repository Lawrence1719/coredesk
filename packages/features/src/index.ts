import "server-only"

import { db } from "@templates/db"
import { orgFeatures } from "@templates/db/schema"
import { eq, sql } from "drizzle-orm"

import {
  FEATURE_DEFAULTS,
  type Features,
  type FeaturesPatch,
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

/** The business's features: its stored choices over the defaults. */
export async function getFeatures(orgId: string, t: Tx | typeof db = db): Promise<Features> {
  const [row] = await t
    .select({ settings: orgFeatures.settings })
    .from(orgFeatures)
    .where(eq(orgFeatures.orgId, orgId))
  return mergeFeatures(FEATURE_DEFAULTS, row?.settings)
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
  return db.transaction(async (tx) => {
    await tx
      .insert(orgFeatures)
      .values({ orgId: ctx.orgId, settings: {} })
      .onConflictDoNothing({ target: orgFeatures.orgId })
    const [row] = await tx
      .select({ settings: orgFeatures.settings })
      .from(orgFeatures)
      .where(eq(orgFeatures.orgId, ctx.orgId))
      .for("update")
    const current = mergeFeatures(FEATURE_DEFAULTS, row?.settings)
    const next = mergeFeatures(FEATURE_DEFAULTS, apply(current, p))
    await tx
      .update(orgFeatures)
      .set({ settings: sql`${JSON.stringify(next)}::jsonb`, updatedBy: ctx.user.id })
      .where(eq(orgFeatures.orgId, ctx.orgId))
    return next
  })
}

function apply(current: Features, patch: FeaturesPatch): Features {
  const out = structuredClone(current) as Record<string, Record<string, unknown>>
  for (const [group, values] of Object.entries(patch)) {
    if (!values) continue
    out[group] = { ...out[group], ...values }
  }
  return out as Features
}
