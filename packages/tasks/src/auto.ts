import "server-only"

import { db } from "@templates/db"
import { member, type TaskSource, task, taskRouting, user } from "@templates/db/schema"
import { notify } from "@templates/notifications"
import { and, asc, eq, ne } from "drizzle-orm"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Tasks the system raises for other modules: a product to reorder, an
 * invoice to chase. One open task per source (enforced by a unique index),
 * so raising it again is harmless. Finishing the work closes it.
 */
export type Duty = "reorders" | "collections"

/** Who handles a duty: the person set in task routing, or the organization's first owner. */
export async function assigneeFor(orgId: string, duty: Duty, t: Tx | typeof db = db) {
  const [routing] = await t.select().from(taskRouting).where(eq(taskRouting.orgId, orgId))
  const chosen = duty === "reorders" ? routing?.reordersAssigneeId : routing?.collectionsAssigneeId
  if (chosen) {
    // Only if they're still in the organization.
    const [m] = await t
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, orgId), eq(member.userId, chosen)))
    if (m) return chosen
  }
  const [owner] = await t
    .select({ userId: member.userId })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.role, "owner")))
    .orderBy(asc(member.createdAt))
    .limit(1)
  return owner?.userId ?? null
}

export async function getTaskRouting(orgId: string) {
  const [r] = await db.select().from(taskRouting).where(eq(taskRouting.orgId, orgId))
  return {
    reordersAssigneeId: r?.reordersAssigneeId ?? null,
    collectionsAssigneeId: r?.collectionsAssigneeId ?? null,
  }
}

/** Sets who gets automatic tasks. Both must be members of the organization (or null for the owner). */
export async function setTaskRouting(
  orgId: string,
  input: { reordersAssigneeId: string | null; collectionsAssigneeId: string | null },
) {
  for (const id of [input.reordersAssigneeId, input.collectionsAssigneeId]) {
    if (!id) continue
    const [m] = await db
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, orgId), eq(member.userId, id)))
    if (!m) throw new Error("not a member")
  }
  await db
    .insert(taskRouting)
    .values({ orgId, ...input })
    .onConflictDoUpdate({ target: taskRouting.orgId, set: input })
}

/**
 * Raises a task for a source unless one is already open. Returns the new task,
 * or null if there was one already. Pass `tx` to make it part of a bigger change.
 */
export async function raiseTask(
  input: {
    orgId: string
    title: string
    duty: Duty
    dueOn: string
    source: { type: TaskSource; id: string }
    description?: string
  },
  t: Tx | typeof db = db,
) {
  const assigneeId = await assigneeFor(input.orgId, input.duty, t)
  const [row] = await t
    .insert(task)
    .values({
      orgId: input.orgId,
      title: input.title.slice(0, 200),
      description: input.description ?? null,
      assigneeId,
      dueOn: input.dueOn,
      priority: "high",
      sourceType: input.source.type,
      sourceId: input.source.id,
    })
    .onConflictDoNothing()
    .returning()
  return row ?? null
}

/** Tells the assignee about a task just raised. Call after the transaction commits. */
export async function announceTask(
  orgId: string,
  raised: { id: string; title: string; assigneeId: string | null } | null,
) {
  if (!raised?.assigneeId) return
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, raised.assigneeId))
  if (!u) return
  await notify({
    orgId,
    to: [u.id],
    type: "task.assigned",
    title: raised.title,
    body: "Raised automatically.",
    link: `/tasks/${raised.id}`,
  })
}

/** Closes the open task for a source, if any (the reorder arrived, the invoice was paid). */
export async function closeSourceTasks(
  orgId: string,
  source: { type: TaskSource; id: string },
  t: Tx | typeof db = db,
) {
  await t
    .update(task)
    .set({ status: "done", completedAt: new Date() })
    .where(
      and(
        eq(task.orgId, orgId),
        eq(task.sourceType, source.type),
        eq(task.sourceId, source.id),
        ne(task.status, "done"),
      ),
    )
}
