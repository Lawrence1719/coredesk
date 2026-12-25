import "server-only"
import { createHash } from "node:crypto"
import { parseMoney } from "@templates/core"
import { db, type Transaction } from "@templates/db"
import { type PayrollRun, payrollAdjustment, payrollRun, user } from "@templates/db/schema"
import { and, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import {
  frequencies,
  isDay,
  type PayFrequency,
  payKinds,
  payPeriod,
  signedPayItem,
} from "./definitions"
import {
  netTotals,
  type PayrollOptions,
  type PayrollWeek,
  payrollWeek,
  readPayroll,
} from "./payroll"
import { getHrSettings, type HrContext, HrError } from "./service"

const command = z.object({
  orgId: z.uuid(),
  week: z.string().refine(isDay),
  frequency: z.enum(frequencies).default("weekly"),
  overtime: z.string(),
  revision: z.string().length(64),
  action: z.enum(["submit", "approve", "return", "pay", "adjust"]),
  employeeId: z.uuid().optional(),
  currency: z.string().optional(),
  items: z
    .array(
      z.object({
        kind: z.enum(payKinds),
        label: z.string().trim().min(1).max(80),
        amount: z
          .string()
          .trim()
          .regex(/^\d{1,11}(?:\.\d{1,2})?$/),
      }),
    )
    .max(32)
    .optional(),
  detail: z.string().trim().max(500).optional(),
})
export type PayrollCommand = z.input<typeof command>

function fingerprint(...values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex")
}

// The current week moves while a request is waiting; it is not a pay input.
function inputs(orgId: string, report: PayrollWeek, legacy = false) {
  if (legacy) {
    // Recompute the original fingerprint for submissions already awaiting review at upgrade.
    const { frequency: _, ...old } = report
    const people = report.people.map(
      ({ items, baseCents, netCents, adjustmentCurrency, businessRef, ...person }) => person,
    )
    return fingerprint(orgId, { ...old, people, current: undefined })
  }
  // Display codes are not pay inputs. Keep pre-upgrade payroll reviews valid.
  const people = report.people.map(({ businessRef, ...person }) => person)
  return fingerprint(orgId, { ...report, people, current: undefined })
}
const stale = () => new HrError("Payroll changed. Reload the period and review it again.", 409)

export const cadence = sql<PayFrequency>`coalesce(${payrollRun.snapshot}->>'frequency','weekly')`
async function lastRun(
  tx: Transaction,
  orgId: string,
  week: string,
  frequency: PayFrequency,
  lock = false,
) {
  const query = tx
    .select()
    .from(payrollRun)
    .where(and(eq(payrollRun.orgId, orgId), eq(payrollRun.week, week), eq(cadence, frequency)))
    .orderBy(desc(payrollRun.submittedAt), desc(payrollRun.id))
    .limit(1)
  return (await (lock ? query.for("update") : query))[0]
}

function version(orgId: string, run: PayrollRun | undefined, source: string) {
  // A returned run invalidates old tabs, even if the new figures are identical.
  return fingerprint(orgId, run?.id, run?.status, source)
}

function eligibility(report: PayrollWeek) {
  if (report.week >= report.current) return "The period must end before payroll can be submitted."
  if (report.blocked) return "Resolve all review items before submitting payroll."
  if (!report.totals.some((t) => t.cents > 0)) return "There is no pay to submit for this period."
  if (report.totals.some((t) => !Number.isSafeInteger(t.cents)))
    return "Check the pay rates before submitting payroll."
  return null
}

/** The caller must check HR management access. Never expose the snapshot to the general inbox. */
export async function payrollDesk(ctx: HrContext, opts: PayrollOptions = {}) {
  return db.transaction(
    async (tx) => {
      const settings = await getHrSettings(ctx, tx)
      const { week, frequency, end } = payrollWeek(opts, settings.timeZone)
      const { orgId } = ctx
      const run = await lastRun(tx, orgId, week, frequency)
      const frozen = run && run.status !== "returned"
      // Reopening a returned week must not silently replace its agreed overtime basis.
      const report = frozen
        ? (run.snapshot as PayrollWeek)
        : await readPayroll(
            tx,
            ctx,
            {
              week,
              frequency,
              overtime: opts.overtime ?? (run?.snapshot as PayrollWeek | undefined)?.overtime,
            },
            settings,
          )
      const changed =
        run?.status === "submitted" &&
        inputs(
          orgId,
          await readPayroll(tx, ctx, { week, frequency, overtime: report.overtime }, settings),
          !report.frequency,
        ) !== run.revision
      const revision = version(orgId, run, frozen ? run.revision : inputs(orgId, report))
      const [activeOverlap] = frozen
        ? []
        : await tx
            .select({ week: payrollRun.week, frequency: cadence })
            .from(payrollRun)
            .where(
              and(
                eq(payrollRun.orgId, orgId),
                sql`status <> 'returned' and daterange(week,payroll_end(week,${cadence}),'[]') && daterange(${week}::date,${end}::date,'[]')`,
              ),
            )
            .limit(1)
      const draftOverlap =
        frozen || activeOverlap
          ? undefined
          : (
              await tx.execute<{ week: string; frequency: PayFrequency }>(
                sql`select week::text,frequency from conflicting_pay_draft(${orgId},${week}::date,${frequency})`,
              )
            )[0]
      const overlap = activeOverlap ?? draftOverlap
      const journal =
        run && (run.status === "approved" || run.status === "paid")
          ? Array.from(
              await tx.execute<{
                currency: string
                account: string
                cents: string
                posted_at: string
              }>(sql`
          select currency,account,cents,posted_at from payroll_journal where org_id=${orgId} and run_id=${run.id}
          order by posted_at,currency,cents desc`),
              (r) => ({ ...r, cents: Number(r.cents) }),
            )
          : []
      const queue = await tx
        .select({ week: payrollRun.week, status: payrollRun.status, frequency: cadence })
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
                eq(cadence, frequency),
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
        frequency,
        overlap,
        journal,
        netTotals: netTotals(report),
        blockedReason: draftOverlap
          ? "Another pay period has saved adjustments. Review or clear them before switching periods."
          : overlap
            ? "This period overlaps another payroll. Open that run to review it."
            : eligibility(report),
        run: run
          ? {
              id: run.id,
              businessRef: run.businessRef,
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
  const { orgId, week, frequency, overtime, revision, action, detail } = parsed.data
  if (payPeriod(week, frequency).week !== week) throw stale()
  const actor = ctx.user.id
  try {
    await db.transaction(
      async (tx) => {
        await tx.execute(sql`select set_config('app.payroll_actor',${actor},true)`)
        const run = await lastRun(tx, orgId, week, frequency, true)
        if (action === "submit" || action === "adjust") {
          if (run && run.status !== "returned") throw stale()
          const report = await readPayroll(tx, ctx, { week, frequency, overtime })
          const source = inputs(orgId, report)
          if (
            report.week !== week ||
            report.overtime !== overtime ||
            version(orgId, run, source) !== revision
          )
            throw stale()
          if (action === "adjust") {
            const { employeeId, currency, items } = parsed.data
            const person = report.people.find((p) => p.id === employeeId)
            if (!person || !employeeId || !currency || person.currency !== currency || !items)
              throw stale()
            const amounts = items.map(({ kind, label, amount }) => {
              const cents = parseMoney(amount)
              if (!cents || (currency === "JPY" && cents % 100))
                throw new HrError(
                  "Use positive amounts in the employee’s currency. Yen must be whole numbers.",
                  400,
                )
              return { kind, label, cents }
            })
            if (
              person.baseCents !== null &&
              amounts.reduce((n, item) => n + signedPayItem(item), person.baseCents) < 0
            )
              throw new HrError("Deductions exceed gross earnings.", 400)
            const a = payrollAdjustment
            await tx
              .insert(a)
              .values({
                orgId,
                start: week,
                frequency,
                employeeId,
                currency,
                items: amounts,
                updatedBy: actor,
              })
              .onConflictDoUpdate({
                target: [a.orgId, a.start, a.frequency, a.employeeId],
                set: { currency, items: amounts, updatedBy: actor },
              })
            return
          }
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
          if (
            inputs(
              orgId,
              await readPayroll(tx, ctx, { week, frequency, overtime }),
              !snapshot.frequency,
            ) !== run.revision
          )
            throw new HrError("Pay inputs changed. Return this period for a new review.", 409)
          await tx.update(payrollRun).set({ status: "approved", reviewedBy: actor }).where(target)
        }
      },
      { isolationLevel: "serializable" },
    )
  } catch (error) {
    const e = error as { code?: string; cause?: { code?: string } }
    if ((e.cause?.code ?? e.code) === "23P01")
      throw new HrError("Another payroll already covers part of this period.", 409)
    if (["40001", "23505", "40P01", "23514"].includes(e.cause?.code ?? e.code ?? "")) throw stale()
    throw error
  }
}
