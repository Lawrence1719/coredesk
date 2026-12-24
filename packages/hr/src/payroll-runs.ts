import "server-only"
import { createHash } from "node:crypto"
import { db, type Transaction } from "@templates/db"
import { type PayrollRun, payrollRun, user } from "@templates/db/schema"
import { and, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { isDay, weekStart } from "./definitions"
import { type PayrollWeek, payrollWeek, readPayroll } from "./payroll"
import { getHrSettings, type HrContext, HrError } from "./service"

const command = z.object({
  orgId: z.uuid(),
  week: z.string().refine((day) => isDay(day) && weekStart(day) === day),
  overtime: z.string(),
  revision: z.string().length(64),
  action: z.enum(["submit", "approve", "return", "pay"]),
  detail: z.string().trim().max(500).optional(),
})
export type PayrollCommand = z.input<typeof command>

function fingerprint(...values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex")
}

// The current week moves while a request is waiting; it is not a pay input.
function inputs(orgId: string, report: PayrollWeek) {
  return fingerprint(orgId, { ...report, current: undefined })
}
const stale = () => new HrError("Payroll changed. Reload the week and review it again.", 409)

async function lastRun(tx: Transaction, orgId: string, week: string, lock = false) {
  const query = tx
    .select()
    .from(payrollRun)
    .where(and(eq(payrollRun.orgId, orgId), eq(payrollRun.week, week)))
    .orderBy(desc(payrollRun.submittedAt), desc(payrollRun.id))
    .limit(1)
  return (await (lock ? query.for("update") : query))[0]
}

function version(orgId: string, run: PayrollRun | undefined, source: string) {
  // A returned run invalidates old tabs, even if the new figures are identical.
  return fingerprint(orgId, run?.id, run?.status, source)
}

function eligibility(report: PayrollWeek) {
  if (report.week >= report.current) return "The week must end before payroll can be submitted."
  if (report.blocked) return "Resolve all review items before submitting payroll."
  if (!report.totals.some((t) => t.cents > 0)) return "There is no pay to submit for this week."
  if (report.totals.some((t) => !Number.isSafeInteger(t.cents)))
    return "Check the pay rates before submitting payroll."
  return null
}

/** The caller must check HR management access. Never expose the snapshot to the general inbox. */
export async function payrollDesk(ctx: HrContext, opts: { week?: string; overtime?: string } = {}) {
  return db.transaction(
    async (tx) => {
      const settings = await getHrSettings(ctx, tx)
      const { week } = payrollWeek(opts, settings.timeZone)
      const { orgId } = ctx
      const run = await lastRun(tx, orgId, week)
      const frozen = run && run.status !== "returned"
      // Reopening a returned week must not silently replace its agreed overtime basis.
      const report = frozen
        ? (run.snapshot as PayrollWeek)
        : await readPayroll(
            tx,
            ctx,
            {
              week,
              overtime: opts.overtime ?? (run?.snapshot as PayrollWeek | undefined)?.overtime,
            },
            settings,
          )
      const changed =
        run?.status === "submitted" &&
        inputs(orgId, await readPayroll(tx, ctx, { week, overtime: report.overtime }, settings)) !==
          run.revision
      const revision = version(orgId, run, frozen ? run.revision : inputs(orgId, report))
      const queue = await tx
        .select({ week: payrollRun.week, status: payrollRun.status })
        .from(payrollRun)
        .where(
          and(eq(payrollRun.orgId, orgId), inArray(payrollRun.status, ["submitted", "approved"])),
        )
        .orderBy(payrollRun.week)
      const previous = run
        ? await tx
            .select({
              id: payrollRun.id,
              returnedAt: payrollRun.reviewedAt,
              reason: payrollRun.returnReason,
            })
            .from(payrollRun)
            .where(
              and(
                eq(payrollRun.orgId, orgId),
                eq(payrollRun.week, week),
                eq(payrollRun.status, "returned"),
              ),
            )
            .orderBy(desc(payrollRun.submittedAt))
        : []
      const names = new Map(
        run
          ? (
              await tx
                .select({ id: user.id, name: user.name })
                .from(user)
                .where(
                  inArray(
                    user.id,
                    [run.submittedBy, run.reviewedBy, run.paidBy].filter(
                      (id): id is string => !!id,
                    ),
                  ),
                )
            ).map((u) => [u.id, u.name])
          : [],
      )
      return {
        report,
        revision,
        orgId,
        queue,
        previous: previous.filter((item) => item.id !== run?.id),
        changed,
        blockedReason: eligibility(report),
        run: run
          ? {
              status: run.status,
              submittedBy: names.get(run.submittedBy) ?? "Former manager",
              mine: run.submittedBy === ctx.user.id,
              submittedAt: run.submittedAt,
              reviewedAt: run.reviewedAt,
              paidAt: run.paidAt,
              reviewedBy: run.reviewedBy ? (names.get(run.reviewedBy) ?? "Former manager") : null,
              paidBy: run.paidBy ? (names.get(run.paidBy) ?? "Former manager") : null,
              reference: run.reference,
              returnReason: run.returnReason,
            }
          : null,
      }
    },
    { isolationLevel: "repeatable read" },
  )
}

/** No client-supplied actor, totals or employee rows. The database posts and audits in this transaction. */
export async function changePayroll(ctx: HrContext, input: PayrollCommand) {
  const parsed = command.safeParse(input)
  if (!parsed.success || parsed.data.orgId !== ctx.orgId) throw stale()
  const { orgId, week, overtime, revision, action, detail } = parsed.data
  const actor = ctx.user.id
  try {
    await db.transaction(
      async (tx) => {
        await tx.execute(sql`select set_config('app.payroll_actor',${actor},true)`)
        const run = await lastRun(tx, orgId, week, true)
        if (action === "submit") {
          if (run && run.status !== "returned") throw stale()
          const report = await readPayroll(tx, ctx, { week, overtime })
          const source = inputs(orgId, report)
          if (
            report.week !== week ||
            report.overtime !== overtime ||
            version(orgId, run, source) !== revision
          )
            throw stale()
          const problem = eligibility(report)
          if (problem) throw new HrError(problem, 409)
          await tx
            .insert(payrollRun)
            .values({ orgId, week, snapshot: report, revision: source, submittedBy: actor })
          return
        }
        if (
          !run ||
          version(orgId, run, run.revision) !== revision ||
          run.status !== (action === "pay" ? "approved" : "submitted")
        )
          throw stale()
        const snapshot = run.snapshot as PayrollWeek
        if (snapshot.overtime !== overtime) throw stale()
        const target = and(
          eq(payrollRun.orgId, orgId),
          eq(payrollRun.id, run.id),
          eq(payrollRun.status, run.status),
        )
        if (action === "pay") {
          if (!detail || detail.length > 120)
            throw new HrError("Enter a payment reference of up to 120 characters.", 400)
          await tx
            .update(payrollRun)
            .set({ status: "paid", paidBy: actor, reference: detail })
            .where(target)
        } else if (action === "return") {
          if (!detail) throw new HrError("Explain what needs to change.", 400)
          await tx
            .update(payrollRun)
            .set({ status: "returned", reviewedBy: actor, returnReason: detail })
            .where(target)
        } else {
          if (run.submittedBy === actor)
            throw new HrError("A different HR manager must approve this payroll.", 403)
          if (inputs(orgId, await readPayroll(tx, ctx, { week, overtime })) !== run.revision)
            throw new HrError("Pay inputs changed. Return this week for a new review.", 409)
          await tx.update(payrollRun).set({ status: "approved", reviewedBy: actor }).where(target)
        }
      },
      { isolationLevel: "repeatable read" },
    )
  } catch (error) {
    const e = error as { code?: string; cause?: { code?: string } }
    if (["40001", "23505", "40P01", "23514"].includes(e.cause?.code ?? e.code ?? "")) throw stale()
    throw error
  }
}
