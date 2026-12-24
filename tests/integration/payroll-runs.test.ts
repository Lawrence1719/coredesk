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
import { eq } from "drizzle-orm"
import postgres from "postgres"
import { expect, it } from "vitest"
import { GET } from "@/app/(app)/hr/payroll/export/route"
import { payrollAction } from "@/app/actions/payroll"
import { payrollReview } from "@/lib/payroll"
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
