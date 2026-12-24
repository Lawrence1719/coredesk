import { planModules } from "@templates/core/modules"
import { setFeatures } from "@templates/features"
import {
  addHoliday,
  addTimeEntry,
  cancelLeave,
  clockIn,
  createEmployee,
  decideLeave,
  recordLeave,
  requestLeave,
  saveLeaveType,
  today,
  updateHrSettings,
  weeklyPayroll,
} from "@templates/hr"
import { expect, it } from "vitest"
import { GET } from "@/app/(app)/hr/payroll/export/route"
import { payrollReview } from "@/lib/payroll"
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
  const user = await newOrgOwner("Bakery")
  const ctx = { orgId: user.orgId, user }
  user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: planModules(["hr"]).modules })
  await updateHrSettings(ctx, {
    timeZone: "Asia/Manila",
    weeklyHours: 40,
    workDays: [1, 2, 3, 4, 5],
    leaveYearStartMonth: 1,
  })
  return ctx
}
const download = (revision: string, format = "csv") =>
  GET(
    new Request(
      `http://localhost/hr/payroll/export?week=${week}&revision=${revision}&format=${format}`,
    ),
  )

it("uses the timesheet's local start day for overnight shifts, applies overtime only to excess minutes and splits currencies", async () => {
  const ctx = await setup()
  const e = await createEmployee(ctx, worker)
  for (const day of [week, "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"])
    await addTimeEntry(ctx, e.id, { day, start: "08:00", end: "16:00" })
  await addTimeEntry(ctx, e.id, {
    day: "2026-11-08",
    start: "23:30",
    end: "01:00",
    overnight: true,
  })
  await createEmployee(ctx, {
    ...worker,
    name: "New hire",
    startDate: "2026-11-05",
    payCurrency: "PHP",
    payType: "salary",
    payRate: "520000",
  })
  await createEmployee(ctx, { ...worker, name: "Future hire", startDate: "2026-11-09" })
  const r = await weeklyPayroll(ctx, { week: "2026-11-08", overtime: "1.5" })
  expect(r.week).toBe(week)
  expect(r.people).toHaveLength(2)
  expect(r.people[0]).toMatchObject({ minutes: 2490, overtimeMinutes: 90, grossCents: 84500 })
  expect(r.totals).toEqual([
    { currency: "PHP", cents: 400000 },
    { currency: "USD", cents: 84500 },
  ])
  expect((await weeklyPayroll(ctx, { week, overtime: "99" })).people[0]?.grossCents).toBe(83000)
})

it("requires a leave decision before counting paid half days and reflects cancellation", async () => {
  const ctx = await setup()
  const staff = await addMember(ctx.user, "member")
  const me = { orgId: ctx.orgId, user: staff }
  const e = await createEmployee(ctx, { ...worker, userId: staff.id })
  const paid = await saveLeaveType(ctx, null, { name: "Vacation", paid: true, allowance: "10" })
  const leave = await requestLeave(me, {
    leaveTypeId: paid.id,
    startDay: week,
    endDay: week,
    halfDay: true,
    reason: "Personal",
  })
  await addTimeEntry(ctx, e.id, { day: week, start: "12:00", end: "16:00" })
  const before = await weeklyPayroll(ctx, { week })
  expect(before.people[0]).toMatchObject({ flags: ["Review leave"], grossCents: null })
  expect(JSON.stringify(before)).not.toContain("Personal")
  await expect(decideLeave(me, leave.id, { approve: true })).rejects.toMatchObject({ status: 403 })
  await decideLeave(ctx, leave.id, { approve: true })
  expect((await weeklyPayroll(ctx, { week })).people[0]).toMatchObject({
    paid: 1,
    minutes: 240,
    grossCents: 16000,
  })
  await cancelLeave(ctx, leave.id, { asManager: true })
  expect((await weeklyPayroll(ctx, { week })).people[0]?.grossCents).toBe(8000)
})

it("splits leave across weeks, skips holidays and deducts only unpaid days from salary", async () => {
  const ctx = await setup()
  const e = await createEmployee(ctx, { ...worker, payType: "salary", payRate: "52000" })
  const paid = await saveLeaveType(ctx, null, { name: "Vacation", paid: true, allowance: "10" })
  const unpaid = await saveLeaveType(ctx, null, { name: "Unpaid", paid: false, allowance: "" })
  await addHoliday(ctx, { day: "2026-11-05", name: "Founders Day" })
  await recordLeave(ctx, e.id, {
    leaveTypeId: paid.id,
    startDay: "2026-11-04",
    endDay: "2026-11-09",
  })
  await recordLeave(ctx, e.id, {
    leaveTypeId: unpaid.id,
    startDay: week,
    endDay: week,
    halfDay: true,
  })
  expect((await weeklyPayroll(ctx, { week })).people[0]).toMatchObject({
    paid: 4,
    unpaid: 1,
    grossCents: 90000,
  })
  expect((await weeklyPayroll(ctx, { week: "2026-11-09" })).people[0]).toMatchObject({
    paid: 2,
    unpaid: 0,
    grossCents: 100000,
  })
})

it("does not estimate missing rates, open shifts or worked full days of leave", async () => {
  const ctx = await setup()
  await createEmployee(ctx, { ...worker, payRate: "", name: "A" })
  const e = await createEmployee(ctx, { ...worker, name: "B", userId: ctx.user.id })
  await clockIn(ctx)
  const current = await weeklyPayroll(ctx, { week: today("Asia/Manila") })
  expect(current.blocked).toBe(2)
  expect(current.totals).toEqual([])
  expect(current.people[1]).toMatchObject({
    flags: ["Close shift"],
    minutes: null,
    grossCents: null,
  })
  const staff = await addMember(ctx.user, "admin")
  const paid = await saveLeaveType(ctx, null, { name: "Vacation", paid: true, allowance: "10" })
  await recordLeave({ orgId: ctx.orgId, user: staff }, e.id, {
    leaveTypeId: paid.id,
    startDay: week,
    endDay: week,
  })
  await addTimeEntry(ctx, e.id, { day: week, start: "08:00", end: "10:00" })
  expect((await weeklyPayroll(ctx, { week })).people[1]).toMatchObject({
    flags: ["Check shift during leave"],
    grossCents: null,
  })
})

it("protects pay data, rejects stale downloads and exports no private notes or other organizations", async () => {
  const other = await setup()
  await createEmployee(other, { ...worker, name: "Stranger" })
  const ctx = await setup()
  const e = await createEmployee(ctx, { ...worker, name: "=SUM(3)", privateNotes: "Secret" })
  const { revision } = await payrollReview(week)
  const file = await download(revision)
  expect(file.headers.get("cache-control")).toBe("no-store")
  const csv = await file.text()
  expect(csv).toContain("'=SUM(3)")
  expect(csv).not.toMatch(/Secret|Stranger/)
  expect((await download(revision, "xlsx")).headers.get("content-type")).toContain("spreadsheetml")
  await addTimeEntry(ctx, e.id, { day: week, start: "09:00", end: "17:00" })
  expect((await download(revision)).status).toBe(409)
  const staff = await addMember(ctx.user, "member")
  staff.client.asCurrentRequest()
  await expect(payrollReview(week)).rejects.toMatchObject({ status: 403 })
  expect((await download(revision)).status).toBe(403)
  ctx.user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: { hr: false } })
  expect((await download(revision)).status).toBe(403)
})
