import "server-only"
import { randomUUID } from "node:crypto"
import { db } from "@templates/db"
import { schedulerStep } from "@templates/db/schema"
import { and, eq, sql } from "drizzle-orm"

export const jobs = {
  memberships: "Membership renewals & reminders",
  invoices: "Overdue invoice follow-up",
  events: "Event subscribers",
  integrations: "Integration deliveries",
  ai: "Scheduled AI briefs",
}
type Step = keyof typeof jobs

// This records the sweep, not the result of any individual organization's work.
export async function trackStep<T>(step: Step, work: () => Promise<T>) {
  const runId = randomUUID()
  const values = {
    step,
    runId,
    status: "running" as const,
    startedAt: sql`clock_timestamp()`,
    finishedAt: null,
  }
  await db
    .insert(schedulerStep)
    .values(values)
    .onConflictDoUpdate({ target: schedulerStep.step, set: values })
  let finished = false
  try {
    const result = await work()
    finished = true
    return result
  } finally {
    await db
      .update(schedulerStep)
      .set({ status: finished ? "finished" : "failed", finishedAt: sql`clock_timestamp()` })
      .where(and(eq(schedulerStep.step, step), eq(schedulerStep.runId, runId)))
  }
}

export async function schedulerStatus() {
  const rows = await db
    .select({
      step: schedulerStep.step,
      status: schedulerStep.status,
      startedAt: schedulerStep.startedAt,
      finishedAt: schedulerStep.finishedAt,
      late: sql<boolean>`${schedulerStep.startedAt}<now()-interval '26 hours'`,
      interrupted: sql<boolean>`${schedulerStep.startedAt}<now()-interval '15 minutes'`,
    })
    .from(schedulerStep)
  return Object.entries(jobs).map(([key, label]) => {
    const row = rows.find((r) => r.step === key)
    const status = !row
      ? "Not observed"
      : row.status === "failed"
        ? "Failed"
        : row.status === "running"
          ? row.interrupted
            ? "No finish recorded"
            : "Running"
          : row.late
            ? "Overdue"
            : "Finished"
    return { key, label, status, at: row?.finishedAt ?? row?.startedAt }
  })
}
