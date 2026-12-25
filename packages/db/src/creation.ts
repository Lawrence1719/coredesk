import { createHash } from "node:crypto"
import { and, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type RecordExtension, type Transaction } from "./index"
import { creationReceipt } from "./schema"

export class CreationConflict extends Error {}
export type CreationKey = { requestId: string; custom?: unknown }
type Actor = { orgId: string; user: { id: string } }

// Run after authorization. Lock before looking up the receipt so two simultaneous
// submissions cannot both pass the check. Persist only the digest and the result IDs/codes.
export async function creationAttempt(
  tx: Transaction,
  ctx: Actor,
  requestId: string,
  payload: unknown,
) {
  if (!z.uuid().safeParse(requestId).success) throw new CreationConflict("Reload and try again.")
  const key = { orgId: ctx.orgId, actorId: ctx.user.id, requestId }
  const fingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex")
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${ctx.orgId}),hashtext(${requestId}))`)
  const [prior] = await tx
    .select()
    .from(creationReceipt)
    .where(
      and(
        eq(creationReceipt.orgId, key.orgId),
        eq(creationReceipt.actorId, key.actorId),
        eq(creationReceipt.requestId, key.requestId),
      ),
    )
  if (prior && prior.fingerprint !== fingerprint)
    throw new CreationConflict(
      "This submission was already saved with different details. Reload before creating a new record.",
    )
  return {
    prior: prior?.result,
    remember: async (result: unknown) => {
      await tx.insert(creationReceipt).values({ ...key, fingerprint, result })
    },
  }
}

export async function createItemOnce<T extends { id: string }>(
  ctx: Actor,
  key: CreationKey | undefined,
  payload: unknown,
  create: (tx: Transaction) => Promise<T>,
  read: (tx: Transaction, id: string) => Promise<T | undefined>,
  extend?: RecordExtension,
) {
  return db.transaction(async (tx) => {
    const attempt = key && (await creationAttempt(tx, ctx, key.requestId, [payload, key.custom]))
    if (attempt?.prior) {
      const row = await read(tx, z.uuid().parse(attempt.prior))
      if (!row)
        throw new CreationConflict("This item was already created and is no longer available.")
      return { row, replayed: true }
    }
    const row = await create(tx)
    await extend?.(tx, row.id)
    await attempt?.remember(row.id)
    return { row, replayed: false }
  })
}
