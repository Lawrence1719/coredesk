import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { planModules } from "@templates/core/modules"
import { db } from "@templates/db"
import { auditLog, moneyEntry, payrollRun } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import {
  addTimeEntry,
  createEmployee,
  type PayrollCommand,
  today,
  updateEmployee,
  weekStart,
} from "@templates/hr"
import { eq, sql } from "drizzle-orm"
import postgres from "postgres"
import { expect, it } from "vitest"
import { GET } from "@/app/(app)/hr/payroll/export/route"
import { payrollAction } from "@/app/actions/payroll"
import { payrollReview } from "@/lib/payroll"
import { printRecord } from "@/lib/print-record"
import { loadOverview } from "@/lib/workspace-overview"
import { addMember, newOrgOwner } from "../setup/client"

const week = "2026-11-02"
const worker = {
  name: "Dana",
  employmentType: "full_time",
  startDate: week,
  payRate: "20",
  payCurrency: "USD",
  payType: "hourly",
} as const
async function setup() {
  const user = await newOrgOwner("Depot")
  const reviewer = await addMember(user, "admin")
  const ctx = { orgId: user.orgId, user }
  user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: planModules(["hr"]).modules })
  const e = await createEmployee(ctx, worker)
  await addTimeEntry(ctx, e.id, { day: week, start: "09:00", end: "17:00" })
  return { ctx, reviewer, e }
}
async function command(action: PayrollCommand["action"], detail?: string, day = week) {
  const { orgId, revision, report } = await payrollReview(day)
  return { orgId, week: day, revision, overtime: report.overtime, action, detail }
}
const entries = (orgId: string) => db.select().from(moneyEntry).where(eq(moneyEntry.orgId, orgId))
const runs = (orgId: string) => db.select().from(payrollRun).where(eq(payrollRun.orgId, orgId))

it("locks a second manager’s approval, exports frozen figures and posts once per currency to Finance", async () => {
  const { ctx, reviewer, e } = await setup()
  await setFeatures(ctx, { modules: planModules(["hr", "expenses"]).modules })
  await createEmployee(ctx, {
    ...worker,
    name: "Alex",
    payType: "salary",
    payRate: "520000",
    payCurrency: "PHP",
  })
  expect(await payrollAction(await command("submit"))).toEqual({ ok: true })
  expect(await payrollAction(await command("approve"))).toMatchObject({
    ok: false,
    error: expect.stringMatching(/different HR/),
  })
  expect(await payrollAction(await command("pay", "BANK"))).toMatchObject({ ok: false })
  reviewer.client.asCurrentRequest()
  expect(await payrollAction(await command("approve"))).toEqual({ ok: true })
  expect(await entries(ctx.orgId)).toHaveLength(0)
  await updateEmployee(ctx, e.id, { ...worker, payRate: "33" })
  const locked = await payrollReview(week, "2")
  expect(locked.report.overtime).toBe("1")
  expect(locked.report.people.find((p) => p.id === e.id)?.grossCents).toBe(16000)
  const csv = await GET(
    new Request(`http://localhost/hr/payroll/export?week=${week}&revision=${locked.revision}`),
  )
  expect(await csv.text()).toContain('"160","Approved"')
  expect(await payrollAction(await command("pay", "   "))).toMatchObject({ ok: false })
  const pay = await command("pay", "BANK-710")
  const responses = await Promise.all([payrollAction(pay), payrollAction(pay)])
  expect(responses.filter((r) => r.ok)).toHaveLength(1)
  expect(await payrollAction(pay)).toMatchObject({ ok: false })
  const [run] = await runs(ctx.orgId)
  expect(run).toMatchObject({ status: "paid", reviewedBy: reviewer.id, reference: "BANK-710" })
  expect(
    (await entries(ctx.orgId)).map((m) => [m.source, m.currency, m.amountCents, m.refId]).sort(),
  ).toEqual([
    ["payroll", "PHP", -1000000, run?.id],
    ["payroll", "USD", -16000, run?.id],
  ])
  expect((await loadOverview("finance")).cash?.series.map((s) => s.totals.outCents)).toEqual([
    1000000, 16000,
  ])
  const audit = (await db.select().from(auditLog).where(eq(auditLog.orgId, ctx.orgId))).filter(
    (a) => a.targetType === "payroll_run",
  )
  expect(audit.map((a) => a.action).sort()).toEqual([
    "payroll.approved",
    "payroll.paid",
    "payroll.submitted",
  ])
  expect(JSON.stringify(audit)).not.toMatch(/BANK-710|Dana|grossCents/)
})

it("refuses changed inputs, supports return and resubmission, and rejects stale tabs", async () => {
  const { ctx, e, reviewer } = await setup()
  const draft = await payrollReview(week, "1.5")
  const initial = {
    orgId: ctx.orgId,
    week,
    revision: draft.revision,
    overtime: "1.5",
    action: "submit" as const,
  }
  const submitted = await Promise.all([payrollAction(initial), payrollAction(initial)])
  expect(submitted.filter((r) => r.ok)).toHaveLength(1)
  reviewer.client.asCurrentRequest()
  const approve = await command("approve")
  await addTimeEntry(ctx, e.id, { day: "2026-11-03", start: "10:00", end: "12:00" })
  expect((await payrollReview(week)).changed).toBe(true)
  expect(await payrollAction(approve)).toMatchObject({ ok: false })
  expect(await payrollAction(await command("return", "Correct hours"))).toEqual({ ok: true })
  ctx.user.client.asCurrentRequest()
  expect((await payrollReview(week)).report.overtime).toBe("1.5")
  expect(await payrollAction(initial)).toMatchObject({ ok: false })
  expect(await payrollAction(await command("submit"))).toEqual({ ok: true })
  reviewer.client.asCurrentRequest()
  expect(await payrollAction(approve)).toMatchObject({ ok: false })
  expect(await payrollAction(await command("approve"))).toEqual({ ok: true })
  const result = await payrollReview(week)
  expect(result.report.totals[0]?.cents).toBe(20000)
  expect(result.previous[0]?.reason).toBe("Correct hours")
  expect(await runs(ctx.orgId)).toHaveLength(2)
})

it("blocks unfinished weeks, missing rates, stale previews and unauthorized writes", async () => {
  const { ctx, e } = await setup()
  const submit = await command("submit")
  expect(
    await payrollAction(await command("submit", undefined, weekStart(today("UTC")))),
  ).toMatchObject({ ok: false })
  await updateEmployee(ctx, e.id, { ...worker, payRate: "" })
  expect(await payrollAction(submit)).toMatchObject({ ok: false })
  expect(await payrollAction(await command("submit"))).toMatchObject({ ok: false })
  await updateEmployee(ctx, e.id, worker)
  const staff = await addMember(ctx.user, "member")
  staff.client.asCurrentRequest()
  expect(await payrollAction(submit)).toMatchObject({ ok: false })
  const other = await newOrgOwner("Other")
  other.client.asCurrentRequest()
  expect(await payrollAction(submit)).toMatchObject({ ok: false })
  ctx.user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: { hr: false } })
  expect(await payrollAction(submit)).toMatchObject({ ok: false })
  expect(await runs(ctx.orgId)).toHaveLength(0)
})

it("enforces payroll transitions and ledger integrity under direct SQL", async () => {
  const url = process.env.DATABASE_URL!
  if (!new URL(url).pathname.endsWith("_test"))
    throw new Error("Expected the disposable test database")
  const sql = postgres(url, {
    max: 1,
    onnotice: () => {},
  })
  try {
    await sql.unsafe(readFileSync(new URL("./payroll-rules.sql", import.meta.url), "utf8"))
  } finally {
    await sql.end()
  }
})

it("freezes adjustments, prevents overlapping pay periods and posts net pay once", async () => {
  const { ctx, e, reviewer } = await setup()
  const period = "2026-11-01"
  const review = () => payrollReview(period, "1", "monthly")
  async function target() {
    const { revision } = await review()
    return {
      orgId: ctx.orgId,
      week: period,
      frequency: "monthly" as const,
      overtime: "1",
      revision,
    }
  }
  const lines = [
    { kind: "allowance", label: "Meals", amount: "10" },
    { kind: "bonus", label: "Performance", amount: "30" },
    { kind: "deduction", label: "Advance", amount: "15" },
    { kind: "tax", label: "Withheld", amount: "5" },
  ] as const
  const adjust = {
    ...(await target()),
    action: "adjust" as const,
    employeeId: e.id,
    currency: "USD",
    items: [...lines],
  }
  const staff = await addMember(ctx.user, "member")
  staff.client.asCurrentRequest()
  expect((await payrollAction(adjust)).ok).toBe(false)
  ctx.user.client.asCurrentRequest()
  expect((await payrollAction({ ...adjust, currency: "PHP" })).ok).toBe(false)
  expect(
    (
      await payrollAction({
        ...adjust,
        items: [{ kind: "deduction", label: "Too much", amount: "161" }],
      })
    ).ok,
  ).toBe(false)
  expect(await payrollAction(adjust)).toEqual({ ok: true })
  expect((await payrollReview(week)).overlap).toEqual({ week: period, frequency: "monthly" })
  expect((await payrollAction(await command("submit"))).ok).toBe(false)
  expect((await payrollAction(adjust)).ok).toBe(false)
  expect((await review()).report.people[0]).toMatchObject({
    baseCents: 16000,
    grossCents: 20000,
    netCents: 18000,
  })
  expect(await payrollAction({ ...(await target()), action: "submit" })).toEqual({ ok: true })
  const runId = (await review()).run!.id
  expect(await printRecord("payslip", runId, e.id)).toBeNull()
  expect((await payrollAction({ ...adjust, ...(await target()) })).ok).toBe(false)
  expect((await payrollAction(await command("submit"))).ok).toBe(false)
  reviewer.client.asCurrentRequest()
  expect(await payrollAction({ ...(await target()), action: "approve" })).toEqual({ ok: true })
  expect(await entries(ctx.orgId)).toHaveLength(0)
  expect(
    await payrollAction({ ...(await target()), action: "pay", detail: "External payment" }),
  ).toEqual({ ok: true })
  expect(await entries(ctx.orgId)).toMatchObject([{ amountCents: -18000 }])
  const slip = await printRecord("payslip", runId, e.id)
  expect(slip?.number).toMatch(/-EMP-[0-9]{6}$/)
  expect(slip?.totals.at(-1)).toEqual(["Net pay", "$180.00", true])
  expect(slip?.rows).toContainEqual(["Meals", "Allowance", "$10.00"])
  expect(JSON.stringify(slip)).not.toContain("External payment")
  expect(await printRecord("payslip", runId, ctx.orgId)).toBeNull()
  const csv = await GET(
    new Request(
      "http://localhost/hr/payroll/export?week=" +
        period +
        "&frequency=monthly&revision=" +
        (await review()).revision,
    ),
  )
  expect(await csv.text()).toContain(
    '"Paid","2026-11-30","monthly","160","10","30","15","5","0","180"',
  )
  staff.client.asCurrentRequest()
  expect(await printRecord("payslip", runId, e.id)).toBeNull()
  const outsider = await newOrgOwner("Elsewhere")
  outsider.client.asCurrentRequest()
  expect(await printRecord("payslip", runId, e.id)).toBeNull()
  reviewer.client.asCurrentRequest()
  expect((await review()).journal).toHaveLength(5)
  expect((await review()).journal.reduce((n, r) => n + r.cents, 0)).toBe(0)
})

it("counts first-half hours toward weekly overtime without paying them twice", async () => {
  const { ctx, e } = await setup()
  for (const day of ["09", "10", "11", "12", "13", "14"])
    await addTimeEntry(ctx, e.id, { day: "2026-12-" + day, start: "08:00", end: "18:00" })
  await addTimeEntry(ctx, e.id, { day: "2026-12-15", start: "08:00", end: "18:00" })
  await addTimeEntry(ctx, e.id, { day: "2026-12-16", start: "08:00", end: "18:00" })
  await addTimeEntry(ctx, e.id, { day: "2026-12-17", start: "08:00", end: "18:00" })
  await addTimeEntry(ctx, e.id, { day: "2026-12-18", start: "08:00", end: "18:00" })
  const { report } = await payrollReview("2026-12-20", "1.5", "semi-monthly")
  expect(report.people[0]).toMatchObject({ minutes: 1800, overtimeMinutes: 600, grossCents: 70000 })
  expect(report.end).toBe("2026-12-31")
  expect((await payrollReview("2024-02-16", "1", "semi-monthly")).report.end).toBe("2024-02-29")
})

it("prorates annual pay over the scheduled days in the selected period", async () => {
  const { ctx } = await setup()
  await createEmployee(ctx, {
    ...worker,
    name: "Sam",
    payType: "salary",
    payRate: "50400",
    startDate: "2026-11-16",
  })
  const salary = async (day: string, frequency: string) =>
    (await payrollReview(day, "1", frequency)).report.people.find((p) => p.name === "Sam")
  expect(await salary("2026-11-02", "monthly")).toMatchObject({ scheduled: 11, grossCents: 220000 })
  expect(await salary("2026-11-16", "semi-monthly")).toMatchObject({
    scheduled: 11,
    grossCents: 210000,
  })
  expect(await salary("2026-12-01", "monthly")).toMatchObject({ grossCents: 420000 })
})

it("keeps a previously submitted weekly snapshot reviewable after the upgrade", async () => {
  const { ctx, reviewer, e } = await setup()
  const { frequency, ...old } = (await payrollReview(week)).report
  const snapshot = {
    ...old,
    people: old.people.map(
      ({ businessRef, items, baseCents, netCents, adjustmentCurrency, ...p }) => p,
    ),
  }
  const revision = createHash("sha256")
    .update(JSON.stringify([ctx.orgId, { ...snapshot, current: undefined }]))
    .digest("hex")
  await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.payroll_actor',${ctx.user.id},true)`)
    await tx
      .insert(payrollRun)
      .values({ orgId: ctx.orgId, week, submittedBy: ctx.user.id, revision, snapshot })
  })
  reviewer.client.asCurrentRequest()
  expect((await payrollReview(week)).changed).toBe(false)
  expect(await payrollAction(await command("approve"))).toEqual({ ok: true })
  const approved = await payrollReview(week)
  expect(approved.netTotals).toEqual([{ currency: "USD", cents: 16000 }])
  expect((await printRecord("payslip", approved.run!.id, e.id))?.totals.at(-1)).toEqual([
    "Net pay",
    "$160.00",
    true,
  ])
})

it("holds a changed currency, permits clearing lines and balances a fully deducted run", async () => {
  const { ctx, e, reviewer } = await setup()
  const adjust = async (items: PayrollCommand["items"], currency = "USD") =>
    payrollAction({ ...(await command("adjust")), employeeId: e.id, currency, items })
  const items = [{ kind: "contribution" as const, label: "Plan", amount: "160" }]
  expect(await adjust(items)).toEqual({ ok: true })
  await updateEmployee(ctx, e.id, { ...worker, payCurrency: "JPY" })
  expect((await payrollReview(week)).report.blocked).toBe(1)
  expect((await adjust([{ ...items[0]!, amount: "0.50" }], "JPY")).ok).toBe(false)
  expect(await adjust([], "JPY")).toEqual({ ok: true })
  expect((await payrollReview(week)).report.blocked).toBe(0)
  expect(await adjust(items, "JPY")).toEqual({ ok: true })
  expect(await payrollAction(await command("submit"))).toEqual({ ok: true })
  reviewer.client.asCurrentRequest()
  expect(await payrollAction(await command("approve"))).toEqual({ ok: true })
  expect(await payrollAction(await command("pay", "No cash due"))).toEqual({ ok: true })
  expect(await entries(ctx.orgId)).toHaveLength(0)
  expect((await payrollReview(week)).journal.map((r) => r.cents)).toEqual([16000, -16000])
})
