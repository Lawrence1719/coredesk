import "@/lib/retail"
import { randomUUID } from "node:crypto"
import { createRule } from "@templates/approvals"
import { addDays, today } from "@templates/core"
import { planModules } from "@templates/core/modules"
import { createCustomer } from "@templates/crm"
import { db } from "@templates/db"
import { moneyEntry } from "@templates/db/schema"
import { submitExpense } from "@templates/expenses"
import { setFeatures } from "@templates/features"
import { createLocation } from "@templates/inventory"
import {
  createDraft,
  deletePayment,
  invoiceSummary,
  listInvoices,
  recordPayment,
  sendInvoice,
} from "@templates/invoicing"
import { entriesFor, moneyFlow, recordMoney } from "@templates/ledger"
import {
  applyCredit,
  createBill,
  createCredit,
  deleteSupplierPayment,
  payBill,
} from "@templates/payables"
import { createSupplier } from "@templates/purchasing"
import { parseRange } from "@templates/reports"
import { expect, it, vi } from "vitest"
import { GET } from "@/app/(app)/finance/overview/export/route"
import { defaultLayout } from "@/config/workspace-overview"
import { loadDashboard } from "@/lib/dashboard"
import { changeAccess } from "@/lib/retail-access"
import { JOBS } from "@/lib/retail-rights"
import { loadOverview, saveOverviewLayout } from "@/lib/workspace-overview"
import { addMember, newOrgOwner } from "../setup/client"

vi.mock("@/lib/events", () => ({ flushEventsLater: vi.fn() }))
const tz = "Asia/Manila"
const day = today(tz)
const last = addDays(day, -10)
const download = (format = "csv") =>
  GET(new Request("http://localhost/finance/overview/export?range=7d&format=" + format))
const expenseInput = {
  spentOn: day,
  amount: "12",
  category: "Meals",
  description: "Lunch",
  currency: "USD",
  paidVia: "card",
}

async function setup(...keys: string[]) {
  const user = await newOrgOwner("Market")
  const ctx = { orgId: user.orgId, user }
  user.client.asCurrentRequest()
  await setFeatures(ctx, { modules: planModules(keys).modules, business: { timeZone: tz } })
  return ctx
}

it("separates open balances from actual postings, including credits and reversals", async () => {
  const ctx = await setup("invoicing", "payables", "expenses", "pos")
  const customer = await createCustomer(ctx, { name: "Cedar", kind: "company", status: "active" })
  const doc = {
    customerId: customer.id,
    issueDate: last,
    dueOn: last,
    currency: "USD" as const,
    lines: [{ description: "Service", quantity: "1", unitPrice: "120" }],
  }
  await createDraft(ctx, "invoice", doc)
  await sendInvoice(ctx, (await createDraft(ctx, "quote", doc)).id)
  const inv = await createDraft(ctx, "invoice", doc)
  await sendInvoice(ctx, inv.id)
  const receipt = await recordPayment(ctx, inv.id, { paidOn: last, amount: "45", method: "cash" })
  const supplier = await createSupplier(ctx, {
    name: "River",
    currency: "USD",
    paymentTermsDays: 10,
    leadTimeDays: 2,
  })
  const bill = {
    supplierId: supplier.id,
    supplierRef: "A",
    currency: "USD" as const,
    billDate: last,
    dueDate: day,
    lines: [{ description: "Parts", quantity: "1", unitCost: "80" }],
  }
  await createBill(ctx, { ...bill, supplierRef: "DRAFT" })
  const b = await createBill(ctx, bill, { submit: true })
  const paid = await payBill(ctx, b.id, { paidOn: last, method: "bank_transfer", amount: "20" })
  const credit = await createCredit(ctx, {
    supplierId: supplier.id,
    creditedOn: day,
    currency: "USD",
    amount: "5",
    reason: "Packaging",
  })
  await applyCredit(ctx, credit.id, b.id)
  await submitExpense(ctx, expenseInput)
  await recordMoney(db, {
    orgId: ctx.orgId,
    currency: "USD",
    amountCents: 1000,
    source: "pos",
    refType: "pos_sale",
    refId: randomUUID(),
  })
  const report = await loadOverview("finance", "7d")
  expect(report.summary?.[0]).toMatchObject({
    href: "/invoices?state=unpaid",
    value: "1",
    balances: [{ currency: "USD", cents: 7500, overdueCents: 7500 }],
  })
  expect(report.summary?.[1]).toMatchObject({
    href: "/payables/bills?status=payable",
    value: "1",
    balances: [{ currency: "USD", cents: 5500, overdueCents: 0 }],
  })
  expect(report.summary?.[2]?.value).toBe("0")
  expect(report.cash?.series[0]?.totals).toEqual({ inCents: 5500, outCents: 3200, netCents: 2300 })
  expect(report.cash?.series).toEqual((await loadDashboard(parseRange("7d"))).money)
  const csv = await download()
  expect(csv.headers.get("cache-control")).toBe("no-store")
  expect(await csv.text()).toContain('"USD","55","32","23"')
  expect((await download("xlsx")).headers.get("content-type")).toContain("spreadsheetml")
  // A second business cannot reconcile, remove or even read the first one's payments.
  const foreignUser = await newOrgOwner("Other market")
  const foreign = { orgId: foreignUser.orgId, user: foreignUser }
  const invoiceRows = (orgId: string) => entriesFor(orgId, "invoice_payment", receipt.payment.id)
  const billRows = (orgId: string) => entriesFor(orgId, "supplier_payment", paid.payment.id)
  expect(await invoiceRows(foreign.orgId)).toEqual([])
  expect(await billRows(foreign.orgId)).toEqual([])
  await expect(deletePayment(foreign, receipt.payment.id)).rejects.toMatchObject({ status: 404 })
  await expect(deleteSupplierPayment(foreign, paid.payment.id)).rejects.toMatchObject({
    status: 404,
  })
  expect(await invoiceRows(ctx.orgId)).toMatchObject([
    { amountCents: 4500, source: "invoice", currency: "USD" },
  ])
  expect(await billRows(ctx.orgId)).toMatchObject([
    { amountCents: -2000, source: "purchase", currency: "USD" },
  ])
  // A reversal shares the payment reference; it is a second entry, not an edit.
  for (const correct of [
    () => deletePayment(ctx, receipt.payment.id),
    () => deleteSupplierPayment(ctx, paid.payment.id),
  ]) {
    const attempts = await Promise.allSettled([correct(), correct()])
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1)
  }
  expect((await invoiceRows(ctx.orgId)).map((r) => r.amountCents).sort((a, b) => a - b)).toEqual([
    -4500, 4500,
  ])
  expect((await billRows(ctx.orgId)).map((r) => r.amountCents).sort((a, b) => a - b)).toEqual([
    -2000, 2000,
  ])
  expect(await moneyFlow(foreign.orgId)).toEqual([])
  ctx.user.client.asCurrentRequest()
  const corrected = await loadOverview("finance")
  expect(corrected.cash?.series[0]?.totals).toEqual({
    inCents: 1000,
    outCents: 1200,
    netCents: -200,
  })
  expect(corrected.summary?.map((s) => s.balances?.[0]?.cents)).toEqual([12000, 7500, undefined])
})

it("keeps currencies separate, counts the complete queue and follows the unpaid link", async () => {
  const ctx = await setup("invoicing")
  const customer = await createCustomer(ctx, { name: "Oak", kind: "company", status: "active" })
  for (let n = 0; n < 8; n++) {
    const inv = await createDraft(ctx, "invoice", {
      customerId: customer.id,
      issueDate: last,
      dueOn: n === 0 ? day : last,
      currency: n === 0 ? "PHP" : "USD",
      lines: [{ description: "Service", quantity: "1", unitPrice: "10" }],
    })
    await sendInvoice(ctx, inv.id)
    if (n === 7) await recordPayment(ctx, inv.id, { amount: "10", method: "cash", paidOn: day })
  }
  const report = await loadOverview("finance", "90d")
  expect(report.work?.rows).toHaveLength(5)
  expect(report.summary?.[0]?.balances).toEqual([
    { currency: "PHP", count: 1, cents: 1000, overdueCents: 0 },
    { currency: "USD", count: 6, cents: 6000, overdueCents: 6000 },
  ])
  expect((await listInvoices(ctx, { state: "unpaid" })).total).toBe(7)
  expect(report.cash?.series[0]?.days).toHaveLength(90)
  // No negative zero in formatted daily spending for a receipts-only shop.
  expect(report.cash?.series[0]?.days.at(-1)?.outCents).toBe(0)
  expect((await invoiceSummary(ctx, addDays(day, -1))).collected).toEqual([])
  expect((await invoiceSummary(ctx, addDays(day, 29))).collected).toEqual([
    { currency: "USD", cents: 1000 },
  ])
  expect((await invoiceSummary(ctx, addDays(day, 30))).collected).toEqual([])
})

it("hides other people's expenses, disabled modules, and foreign cash from pages and downloads", async () => {
  const other = await setup("expenses")
  await submitExpense(other, { ...expenseInput, currency: "EUR" })
  const ctx = await setup("expenses")
  await submitExpense(ctx, expenseInput)
  await recordMoney(db, {
    orgId: ctx.orgId,
    source: "invoice",
    currency: "CAD",
    amountCents: 456,
    refId: randomUUID(),
    refType: "invoice_payment",
  })
  const staff = await addMember(ctx.user, "member")
  await createRule(ctx, {
    docType: "expense",
    name: "Review",
    steps: [{ approverType: "user", approverUserId: ctx.user.id }],
  })
  await submitExpense(ctx, { ...expenseInput, amount: "35", description: "Private" })
  await submitExpense(
    { orgId: ctx.orgId, user: staff },
    { ...expenseInput, amount: "15", description: "Taxi" },
  )
  staff.client.asCurrentRequest()
  const mine = await loadOverview("finance")
  expect(mine.cash).toBeNull()
  expect(mine.summary?.[0]?.balances?.[0]?.cents).toBe(1500)
  expect(JSON.stringify(mine)).not.toMatch(/EUR|Private|CAD/)
  expect((await download()).status).toBe(403)
  ctx.user.client.asCurrentRequest()
  const all = await loadOverview("finance")
  expect(all.summary?.[0]?.balances?.[0]?.cents).toBe(5000)
  expect(all.cash?.series.map((s) => s.currency)).toEqual(["USD"])
  expect(await (await download()).text()).not.toMatch(/EUR|CAD|Invoices paid|Purchases/)
  await setFeatures(ctx, { modules: { expenses: false } })
  expect((await download()).status).toBe(403)
})

it("suppresses organization-wide cash for site assignments and respects hidden sections", async () => {
  const ctx = await setup("inventory", "pos", "invoicing")
  const site = await createLocation(ctx, { name: "Store" })
  const staff = await addMember(ctx.user, "member")
  await changeAccess(ctx, {
    type: "profile",
    id: staff.memberId,
    revision: 0,
    grants: [{ kind: "location", target: site.id, rights: JOBS["Stock clerk"]! }],
  })
  staff.client.asCurrentRequest()
  expect((await loadOverview("finance")).cash).toBeNull()
  expect((await download()).status).toBe(403)
  ctx.user.client.asCurrentRequest()
  const view = await loadOverview("finance")
  await saveOverviewLayout("finance", view.memberId, {
    ...defaultLayout,
    order: view.layout.order,
    hidden: ["summary", "trends"],
  })
  expect(await loadOverview("finance")).toMatchObject({ cash: null, summary: null, metrics: null })
})

it("counts local calendar days exactly across daylight saving and excludes future currencies", async () => {
  const ctx = await setup("invoicing")
  for (const [date, currency] of [
    ["2026-03-08T04:59:00Z", "EUR"],
    ["2026-03-08T05:00:00Z", "USD"],
    ["2026-03-09T03:59:00Z", "USD"],
    ["2026-03-09T04:00:00Z", "USD"],
    ["2026-03-10T04:00:00Z", "CAD"],
  ] as const)
    await db.insert(moneyEntry).values({
      orgId: ctx.orgId,
      source: "invoice",
      occurredAt: new Date(date),
      currency,
      amountCents: 100,
      refType: "invoice_payment",
      refId: randomUUID(),
    })
  const report = await moneyFlow(ctx.orgId, {
    days: 2,
    timeZone: "America/New_York",
    now: new Date("2026-03-09T04:30:00Z"),
  })
  expect(report.map((s) => s.currency)).toEqual(["USD"])
  expect(report[0]?.days.map((d) => [d.day, d.netCents])).toEqual([
    ["2026-03-08", 200],
    ["2026-03-09", 100],
  ])
})
