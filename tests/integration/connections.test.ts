import { readFileSync } from "node:fs"
import { collectServicePayment } from "@/app/actions/service-collections"
import { serviceBalances } from "@/lib/service-collections"
import { loadOverview } from "@/lib/workspace-overview"
import "@/lib/retail"

/**
 * How the modules work together: one money ledger, and the links between
 * bookings, staff, the till, memberships, deals, orders, stock and tasks.
 */
import { randomUUID } from "node:crypto"

import {
  availability,
  createBooking,
  saveResource,
  saveService,
  setBookingStatus,
  setHours,
  updateBookingSettings,
  zonedToUtc,
} from "@templates/bookings"
import { createCustomer, createDeal, moveDeal } from "@templates/crm"
import { db } from "@templates/db"
import { booking, invoice, moneyEntry, salesOrder, task } from "@templates/db/schema"
import { setFeatures } from "@templates/features"
import {
  clockIn,
  createEmployee,
  decideLeave,
  recordLeave,
  requestLeave,
  saveLeaveType,
  updateHrSettings,
} from "@templates/hr"
import { createLocation, createProduct, receiveStock } from "@templates/inventory"
import {
  chaseOverdueInvoices,
  createDraft,
  deletePayment,
  getInvoice,
  recordPayment,
  sendInvoice,
} from "@templates/invoicing"
import { customerMoney, moneyByDay } from "@templates/ledger"
import {
  renewMembership,
  savePlan,
  startMembership,
  updateMembershipSettings,
} from "@templates/memberships"
import { orderFromDeal } from "@templates/orders"
import {
  checkout,
  getSale,
  openShift,
  refundSale,
  saveRegister,
  tillCatalog,
  updatePosSettings,
} from "@templates/pos"
import { setTaskRouting } from "@templates/tasks"
import { and, eq, sql } from "drizzle-orm"
import { describe, expect, it } from "vitest"

import { flushEvents } from "@/lib/events"
import { addMember, newOrgOwner } from "../setup/client"

type Person = { id: string; name: string; email: string }
const ctxOf = (orgId: string, u: Person) => ({
  orgId,
  user: { id: u.id, name: u.name, email: u.email },
})

const TZ = "Asia/Manila"
const todayIn = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, dateStyle: "short" }).format(new Date())
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

async function setup() {
  const org = await newOrgOwner("Northwind")
  const ctx = ctxOf(org.orgId, org)
  await updatePosSettings(ctx, {
    receiptPrefix: "R-",
    currency: "USD",
    taxRate: "0",
    pricesIncludeTax: true,
    maxDiscount: "10",
    timeZone: TZ,
  })
  await updateMembershipSettings(ctx, { timeZone: TZ, checkInCooldownMinutes: 60, reminderDays: 7 })
  const [shop, mae, bluebay, latte, club] = await Promise.all([
    createLocation(ctx, { name: "Shop" }),
    createCustomer(ctx, {
      kind: "person",
      name: "Mae Santos",
      email: "mae@example.test",
      status: "active",
    }),
    createCustomer(ctx, {
      kind: "company",
      name: "Bluebay Cafe",
      email: "orders@bluebay.test",
      status: "active",
    }),
    createProduct(ctx, {
      sku: "LAT",
      name: "Latte",
      unit: "pcs",
      currency: "USD",
      price: "5",
      reorderPoint: "10",
      reorderQty: "50",
    }),
    savePlan(ctx, null, {
      name: "Coffee Club",
      price: "29",
      currency: "USD",
      periodUnit: "month",
      periodCount: 1,
      tillDiscount: "10",
    }),
  ])
  await receiveStock(ctx, latte.id, { locationId: shop.id, quantity: "14" })
  const till = await saveRegister(ctx, null, { name: "Front", locationId: shop.id })
  await openShift(ctx, till.id, { openingFloat: "0" })
  return { org, ctx, shop, mae, bluebay, latte, club, till }
}

type S = Awaited<ReturnType<typeof setup>>
const sellPaid = async (
  s: S,
  cents: number,
  extra: { customerId?: string | null; qty?: string } = {},
) =>
  checkout(s.ctx, {
    registerId: s.till.id,
    clientKey: randomUUID(),
    customerId: extra.customerId ?? null,
    lines: [{ productId: s.latte.id, quantity: extra.qty ?? "2" }],
    payments: [{ tender: "card", amount: (cents / 100).toFixed(2) }],
  })
const ledger = (orgId: string) => db.select().from(moneyEntry).where(eq(moneyEntry.orgId, orgId))
const openTasks = (orgId: string, type: "product" | "invoice", id: string) =>
  db
    .select()
    .from(task)
    .where(and(eq(task.orgId, orgId), eq(task.sourceType, type), eq(task.sourceId, id)))
    .then((r) => r.filter((t) => t.status !== "done"))

describe("one money ledger", () => {
  it("records till sales and refunds with the sale, and they add up per day and per customer", async () => {
    const s = await setup()
    const { sale } = await sellPaid(s, 1000, { customerId: s.bluebay.id })
    const lineId = (await getSale(s.ctx, sale.id)).lines[0]?.id as string
    await refundSale(s.ctx, sale.id, {
      registerId: s.till.id,
      tender: "card",
      reason: "Spilled",
      lines: [{ lineId, quantity: "1" }],
    })
    const rows = await ledger(s.org.orgId)
    expect(rows.map((r) => [r.source, r.refType, r.amountCents]).sort()).toEqual([
      ["pos", "pos_refund", -500],
      ["pos", "pos_sale", 1000],
    ])
    const days = await moneyByDay(s.org.orgId, { days: 2, timeZone: TZ })
    expect(days[0]?.days.at(-1)).toMatchObject({ total: 500, bySource: { pos: 500 } })
    expect((await customerMoney(s.org.orgId, s.bluebay.id)).totals).toEqual([
      {
        currency: "USD",
        total: 500,
        bySource: {
          pos: 500,
          invoice: 0,
          booking: 0,
          membership: 0,
          purchase: 0,
          expense: 0,
          payroll: 0,
        },
      },
    ])
    // Append-only, even with direct SQL.
    await expect(
      db.update(moneyEntry).set({ amountCents: 1 }).where(eq(moneyEntry.orgId, s.org.orgId)),
    ).rejects.toThrow()
    await expect(db.delete(moneyEntry).where(eq(moneyEntry.orgId, s.org.orgId))).rejects.toThrow()
  })

  it("records invoice payments, and a removed payment as a correcting entry", async () => {
    const s = await setup()
    const today = todayIn()
    const inv = await createDraft(s.ctx, "invoice", {
      customerId: s.bluebay.id,
      issueDate: today,
      dueOn: addDays(today, 14),
      currency: "USD",
      lines: [{ description: "Beans", quantity: "2", unitPrice: "40", taxRate: "0" }],
    })
    await sendInvoice(s.ctx, inv.id)
    const { payment } = await recordPayment(s.ctx, inv.id, {
      amount: "50",
      method: "bank_transfer",
      paidOn: today,
    })
    await deletePayment(s.ctx, payment?.id as string)
    const rows = await ledger(s.org.orgId)
    expect(rows.map((r) => [r.source, r.amountCents, r.customerId]).sort()).toEqual([
      ["invoice", -5000, s.bluebay.id],
      ["invoice", 5000, s.bluebay.id],
    ])
  })

  it("keeps desk payments available without Invoicing but cannot invoice a sign-up or renewal", async () => {
    const s = await setup()
    const input = { customerId: s.mae.id, planId: s.club.id, startDay: todayIn() }
    await setFeatures(s.ctx, { modules: { invoicing: false } })
    await expect(startMembership(s.ctx, { ...input, paidVia: "invoice" })).rejects.toThrow(
      /invoicing/i,
    )
    const m = await startMembership(s.ctx, { ...input, paidVia: "cash" })
    const renewal = { paidVia: "invoice" as const, expectedPeriodEnd: m.periodEnd }
    await expect(renewMembership(s.ctx, m.id, renewal)).rejects.toThrow(/invoicing/i)
    expect(await db.select().from(invoice).where(eq(invoice.orgId, s.org.orgId))).toHaveLength(0)
    await setFeatures(s.ctx, { modules: { invoicing: true } })
    await renewMembership(s.ctx, m.id, renewal)
    await expect(renewMembership(s.ctx, m.id, renewal)).rejects.toThrow(/already renewed/i)
    expect(await db.select().from(invoice).where(eq(invoice.orgId, s.org.orgId))).toHaveLength(1)
    expect(await ledger(s.org.orgId)).toHaveLength(1)
  })

  it("rejects fractional yen before opening a charge", async () => {
    const s = await setup()
    await expect(
      savePlan(s.ctx, null, {
        name: "Monthly",
        currency: "JPY",
        price: "100.5",
        periodUnit: "month",
        periodCount: 1,
      }),
    ).rejects.toMatchObject({ fieldErrors: { price: expect.any(String) } })
    await expect(
      saveService(s.ctx, null, {
        name: "Visit",
        currency: "JPY",
        price: "100.5",
        durationMinutes: 45,
        bufferMinutes: 0,
        resourceIds: [],
      }),
    ).rejects.toMatchObject({ fieldErrors: { price: expect.any(String) } })
  })

  it("keeps deferred membership balances separate across renewals and checks access", async () => {
    const s = await setup()
    const orgId = s.org.orgId
    const m = await startMembership(s.ctx, {
      customerId: s.mae.id,
      planId: s.club.id,
      startDay: todayIn(),
      paidVia: "later",
    })
    const [first] = await serviceBalances(orgId, "membership")
    expect(first).toMatchObject({ dueCents: 2900, periodStart: todayIn() })
    expect(await ledger(orgId)).toEqual([])
    await renewMembership(s.ctx, m.id, { paidVia: "later", expectedPeriodEnd: m.periodEnd })
    const input = {
      orgId,
      source: "membership",
      refId: first!.refId,
      priorCents: 0,
      currency: "USD",
      amount: "9",
      method: "card",
    } as const
    const other = await newOrgOwner("Elsewhere")
    other.client.asCurrentRequest()
    expect(await collectServicePayment(input)).toMatchObject({ ok: false })
    expect(await collectServicePayment({ ...input, orgId: other.orgId })).toMatchObject({
      ok: false,
    })
    s.org.client.asCurrentRequest()
    await setFeatures(s.ctx, { modules: { memberships: false } })
    expect(await collectServicePayment(input)).toMatchObject({ ok: false })
    await setFeatures(s.ctx, { modules: { memberships: true } })
    expect(await collectServicePayment(input)).toMatchObject({ ok: true })
    expect((await serviceBalances(orgId, "membership", m.id)).map((b) => b.dueCents)).toEqual([
      2000, 2900,
    ])
    expect(await collectServicePayment({ ...input, amount: "20", priorCents: 900 })).toMatchObject({
      ok: true,
    })
    expect(await serviceBalances(orgId, "membership")).toMatchObject([{ dueCents: 2900 }])
    const report = await loadOverview("finance", "7d")
    expect(report.summary).toContainEqual(
      expect.objectContaining({
        label: "Unpaid membership periods",
        value: "1",
        balances: [{ currency: "USD", count: 1, cents: 2900, overdueCents: 0 }],
      }),
    )
    expect(report.cash?.series[0]?.totals.inCents).toBe(2900)
    expect((await ledger(orgId)).map((e) => e.amountCents).sort((a, b) => a - b)).toEqual([
      900, 2000,
    ])
  })

  it("records club periods paid at the desk, but not invoiced or free ones", async () => {
    const s = await setup()
    const m = await startMembership(s.ctx, {
      customerId: s.mae.id,
      planId: s.club.id,
      startDay: todayIn(),
      paidVia: "cash",
    })
    await renewMembership(s.ctx, m.id, { paidVia: "free", expectedPeriodEnd: m.periodEnd })
    const rows = await ledger(s.org.orgId)
    expect(rows.map((r) => [r.source, r.amountCents, r.customerId])).toEqual([
      ["membership", 2900, s.mae.id],
    ])
  })
})

describe("disabled till integrations", () => {
  it("hides disabled data and refuses stale customer and product IDs without charging", async () => {
    const s = await setup()
    await setFeatures(s.ctx, { modules: { inventory: false, crm: false } })
    expect(await tillCatalog(s.ctx, s.till.id)).toMatchObject({ products: [], customers: [] })
    await expect(sellPaid(s, 1000, { customerId: s.mae.id })).rejects.toThrow(
      "Customers are disabled",
    )
    await expect(sellPaid(s, 1000)).rejects.toThrow("Inventory is disabled")
    expect(await ledger(s.org.orgId)).toEqual([])
  })

  it("keeps the sale but skips disabled discounts and reorder tasks", async () => {
    const s = await setup()
    await startMembership(s.ctx, {
      customerId: s.mae.id,
      planId: s.club.id,
      startDay: todayIn(),
      paidVia: "card",
    })
    await setFeatures(s.ctx, { modules: { memberships: false, tasks: false } })
    const result = await sellPaid(s, 2500, { customerId: s.mae.id, qty: "5" })
    expect(result.memberDiscountBp).toBe(0)
    expect(await openTasks(s.org.orgId, "product", s.latte.id)).toEqual([])
  })
})

describe("the till and memberships", () => {
  it("gives club members their plan's discount automatically", async () => {
    const s = await setup()
    await startMembership(s.ctx, {
      customerId: s.mae.id,
      planId: s.club.id,
      startDay: todayIn(),
      paidVia: "card",
    })
    const r = await sellPaid(s, 900, { customerId: s.mae.id })
    expect(r.sale.totalCents).toBe(900) // 2 × $5, 10% off
    expect(r.memberDiscountBp).toBe(1000)
    const walkIn = await sellPaid(s, 1000)
    expect(walkIn.sale.totalCents).toBe(1000)
  })
})

describe("the till and staff", () => {
  it("can require the cashier to be clocked in", async () => {
    const s = await setup()
    await updatePosSettings(s.ctx, {
      receiptPrefix: "R-",
      currency: "USD",
      taxRate: "0",
      pricesIncludeTax: true,
      maxDiscount: "10",
      timeZone: TZ,
      requireClockIn: true,
    })
    await expect(sellPaid(s, 1000)).rejects.toMatchObject({
      message: "Clock in under Staff before using the till.",
    })
    await createEmployee(s.ctx, {
      name: s.org.name,
      employmentType: "full_time",
      startDate: "2026-01-01",
      userId: s.org.id,
    })
    await clockIn(s.ctx)
    await expect(sellPaid(s, 1000)).resolves.toMatchObject({ replay: false })
  })
})

describe("bookings, money and staff", () => {
  async function salon() {
    const s = await setup()
    await updateBookingSettings(s.ctx, {
      timeZone: TZ,
      slotMinutes: 30,
      minNoticeMinutes: 0,
      maxDaysAhead: 365,
      cancelNoticeMinutes: 60,
      requireApproval: false,
      publicEnabled: false,
    })
    const ana = await saveResource(s.ctx, null, { name: "Ana", userId: s.org.id })
    const tasting = await saveService(s.ctx, null, {
      name: "Tasting",
      durationMinutes: 45,
      bufferMinutes: 0,
      price: "15",
      currency: "USD",
      resourceIds: [],
    })
    const free = await saveService(s.ctx, null, {
      name: "Consult",
      durationMinutes: 15,
      bufferMinutes: 0,
      price: "0",
      currency: "USD",
      resourceIds: [],
    })
    await setHours(
      s.ctx,
      ana.id,
      [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({ weekday, start: "09:00", end: "17:00" })),
    )
    const emp = await createEmployee(s.ctx, {
      name: "Ana",
      employmentType: "full_time",
      startDate: "2026-01-01",
      userId: s.org.id,
    })
    await updateHrSettings(s.ctx, {
      timeZone: TZ,
      workDays: [1, 2, 3, 4, 5, 6, 7],
      leaveYearStartMonth: 1,
      weeklyHours: 40,
    })
    const vacation = await saveLeaveType(s.ctx, null, {
      name: "Vacation",
      allowance: "20",
      paid: true,
    })
    return { ...s, ana, tasting, free, emp, vacation }
  }
  const hourAgo = () => new Date(Date.now() - 3_600_000).toISOString()

  it("keeps the booking open when company billing is disabled, then bills once on retry", async () => {
    const s = await salon()
    const visit = await createBooking(s.ctx, {
      serviceId: s.tasting.id,
      resourceId: s.ana.id,
      startsAt: hourAgo(),
      customerName: "Bluebay",
      customerId: s.bluebay.id,
    })
    await setFeatures(s.ctx, { modules: { invoicing: false } })
    await expect(setBookingStatus(s.ctx, visit.id, "completed")).rejects.toThrow(/invoicing/i)
    expect(await db.select().from(booking).where(eq(booking.id, visit.id))).toMatchObject([
      { status: "confirmed", invoiceId: null, chargedAt: null },
    ])
    expect(await ledger(s.org.orgId)).toHaveLength(0)
    await setFeatures(s.ctx, { modules: { invoicing: true } })
    const attempts = await Promise.allSettled(
      [1, 2].map(() => setBookingStatus(s.ctx, visit.id, "completed")),
    )
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    expect(await db.select().from(invoice).where(eq(invoice.orgId, s.org.orgId))).toMatchObject([
      { status: "draft", totalCents: 1500 },
    ])
  })

  it("completes unpaid, collects once, invoices a business and never charges a free visit", async () => {
    const s = await salon()
    const person = await createBooking(s.ctx, {
      serviceId: s.tasting.id,
      resourceId: s.ana.id,
      startsAt: hourAgo(),
      customerName: "Mae",
      customerId: s.mae.id,
    })
    await setBookingStatus(s.ctx, person.id, "completed")
    expect(await ledger(s.org.orgId)).toEqual([])
    await expect(setBookingStatus(s.ctx, person.id, "completed")).rejects.toMatchObject({
      status: 409,
    })
    const company = await createBooking(s.ctx, {
      serviceId: s.tasting.id,
      resourceId: s.ana.id,
      startsAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      customerName: "Bluebay team",
      customerId: s.bluebay.id,
    })
    await setBookingStatus(s.ctx, company.id, "completed")
    const freebie = await createBooking(s.ctx, {
      serviceId: s.free.id,
      resourceId: s.ana.id,
      startsAt: new Date(Date.now() - 4 * 3_600_000).toISOString(),
      customerName: "Walk-in",
    })
    await setBookingStatus(s.ctx, freebie.id, "completed")

    const orgId = s.org.orgId
    s.org.client.asCurrentRequest()
    await saveService(s.ctx, s.tasting.id, {
      name: "Tasting",
      durationMinutes: 45,
      bufferMinutes: 0,
      price: "25",
      currency: "EUR",
      resourceIds: [],
    })
    expect(await serviceBalances(orgId, "booking")).toMatchObject([
      { refId: person.id, dueCents: 1500, currency: "USD" },
    ])
    const input = {
      orgId,
      source: "booking",
      refId: person.id,
      priorCents: 0,
      currency: "USD",
      amount: "5",
      method: "cash",
    } as const
    for (const patch of [
      { amount: "0" },
      { amount: "5.001" },
      { amount: "-1" },
      { currency: "EUR" },
      { refId: company.id },
      { refId: freebie.id },
    ])
      expect(await collectServicePayment({ ...input, ...patch })).toMatchObject({ ok: false })
    const results = await Promise.all([collectServicePayment(input), collectServicePayment(input)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(await serviceBalances(orgId, "booking", person.id)).toMatchObject([
      { paidCents: 500, dueCents: 1000, receipts: [{ method: "cash", cents: 500 }] },
    ])
    const report = await loadOverview("finance", "7d")
    expect(report.summary).toContainEqual(
      expect.objectContaining({
        label: "Unpaid bookings",
        value: "1",
        balances: [{ currency: "USD", count: 1, cents: 1000, overdueCents: 0 }],
      }),
    )
    expect(report.cash?.series[0]?.totals.inCents).toBe(500)
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('test.visit',${person.id},true)`)
        await tx.execute(
          sql.raw(readFileSync(new URL("./service-collection-rules.sql", import.meta.url), "utf8")),
        )
        tx.rollback()
      }),
    ).rejects.toThrow("Rollback")
    expect(
      await collectServicePayment({ ...input, priorCents: 500, amount: "10.01" }),
    ).toMatchObject({ ok: false })
    expect(
      await collectServicePayment({ ...input, priorCents: 500, amount: "10", method: "card" }),
    ).toMatchObject({ ok: true })
    expect(await serviceBalances(orgId, "booking")).toEqual([])
    expect(await serviceBalances(orgId, "booking", person.id)).toMatchObject([
      { dueCents: 0, paidCents: 1500 },
    ])
    const rows = await ledger(orgId)
    expect(
      rows
        .sort((a, b) => a.amountCents - b.amountCents)
        .map((r) => [r.source, r.amountCents, r.customerId]),
    ).toEqual([
      ["booking", 500, s.mae.id],
      ["booking", 1000, s.mae.id],
    ])
    const [b] = await db.select().from(booking).where(eq(booking.id, company.id))
    expect(b?.invoiceId).toBeTruthy()
    const inv = await getInvoice(s.ctx, b?.invoiceId as string)
    expect(inv.invoice).toMatchObject({
      status: "draft",
      totalCents: 1500,
      customerId: s.bluebay.id,
    })
  })

  it("blocks bookings while someone is on approved leave, and won't approve leave over their bookings", async () => {
    const s = await salon()
    const day = addDays(todayIn(), 10)
    const at = (hhmm: string, d = day) =>
      zonedToUtc(d, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), TZ) as Date
    expect(
      (await availability(s.org.orgId, { serviceId: s.tasting.id, resourceId: s.ana.id, day }))
        .slots.length,
    ).toBeGreaterThan(0)
    const staff = await addMember(s.org, "admin")
    const reviewer = ctxOf(s.org.orgId, staff)
    const entry = { leaveTypeId: s.vacation.id, startDay: day, endDay: day }
    await expect(recordLeave(s.ctx, s.emp.id, entry)).rejects.toMatchObject({ status: 403 })
    await recordLeave(reviewer, s.emp.id, entry)
    expect(
      (await availability(s.org.orgId, { serviceId: s.tasting.id, resourceId: s.ana.id, day }))
        .slots,
    ).toEqual([])
    await expect(
      createBooking(s.ctx, {
        serviceId: s.tasting.id,
        resourceId: s.ana.id,
        startsAt: at("10:00").toISOString(),
        customerName: "Mae",
      }),
    ).rejects.toMatchObject({ fieldErrors: { resourceId: "Ana is on leave that day" } })

    // A booking first, then a leave request over it: approving is refused.
    const later = addDays(day, 7)
    await createBooking(s.ctx, {
      serviceId: s.tasting.id,
      resourceId: s.ana.id,
      startsAt: at("11:00", later).toISOString(),
      customerName: "Mae",
    })
    await expect(
      recordLeave(reviewer, s.emp.id, { ...entry, startDay: later, endDay: later }),
    ).rejects.toMatchObject({
      message: "Ana has 1 booking in those days. Move or cancel it first.",
    })
    const r = await requestLeave(s.ctx, {
      leaveTypeId: s.vacation.id,
      startDay: later,
      endDay: later,
    })
    await expect(
      decideLeave(ctxOf(s.org.orgId, staff), r.id, { approve: true }),
    ).rejects.toMatchObject({
      message: "Ana has 1 booking in those days. Move or cancel it first.",
    })
  })
})

describe("deals, orders and tasks", () => {
  it("runs the real won-deal subscriber only for enabled handoffs", async () => {
    const s = await setup()
    for (const enabled of [false, true]) {
      await setFeatures(s.ctx, { modules: { orders: enabled } })
      const d = await createDeal(s.ctx, s.bluebay.id, {
        title: "Beans",
        value: "480",
        currency: "USD",
        stage: "proposal",
      })
      await moveDeal(s.ctx, d.id, "won")
      await flushEvents(s.org.orgId)
      await flushEvents(s.org.orgId)
      const orders = await db.select().from(salesOrder).where(eq(salesOrder.dealId, d.id))
      expect(orders).toMatchObject(
        enabled ? [{ status: "draft", customerId: s.bluebay.id, totalCents: 48000 }] : [],
      )
    }
  })

  it("turns a won deal into one draft order, even when asked twice at once", async () => {
    const s = await setup()
    const d = await createDeal(s.ctx, s.bluebay.id, {
      title: "Monthly beans",
      value: "480",
      currency: "USD",
      stage: "proposal",
    })
    await expect(orderFromDeal(s.ctx, d.id)).rejects.toMatchObject({ status: 409 })
    await moveDeal(s.ctx, d.id, "won")
    const [a, b] = await Promise.all([orderFromDeal(s.ctx, d.id), orderFromDeal(s.ctx, d.id)])
    expect(a.order.id).toBe(b.order.id)
    expect(a.order).toMatchObject({
      status: "draft",
      customerId: s.bluebay.id,
      totalCents: 48000,
      dealId: d.id,
    })
  })

  it("raises one reorder task when stock runs low, for whoever handles reorders, and closes it on delivery", async () => {
    const s = await setup()
    const eli = await addMember(s.org, "member")
    await setTaskRouting(s.org.orgId, { reordersAssigneeId: eli.id, collectionsAssigneeId: null })
    await sellPaid(s, 1500, { qty: "3" }) // 14 → 11
    expect(await openTasks(s.org.orgId, "product", s.latte.id)).toHaveLength(0)
    await sellPaid(s, 500, { qty: "1" }) // 10: at the reorder point
    await sellPaid(s, 500, { qty: "1" }) // 9
    const open = await openTasks(s.org.orgId, "product", s.latte.id)
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({ assigneeId: eli.id, title: "Reorder Latte (10 pcs left)" })
    await receiveStock(s.ctx, s.latte.id, { locationId: s.shop.id, quantity: "50" })
    expect(await openTasks(s.org.orgId, "product", s.latte.id)).toHaveLength(0)
  })

  it("chases overdue invoices once, and paying in full closes the chase", async () => {
    const s = await setup()
    const gio = await addMember(s.org, "admin")
    await setTaskRouting(s.org.orgId, { reordersAssigneeId: null, collectionsAssigneeId: gio.id })
    const today = todayIn()
    const inv = await createDraft(s.ctx, "invoice", {
      customerId: s.bluebay.id,
      issueDate: addDays(today, -20),
      dueOn: addDays(today, -5),
      currency: "USD",
      lines: [{ description: "Beans", quantity: "1", unitPrice: "120", taxRate: "0" }],
    })
    await sendInvoice(s.ctx, inv.id)
    await setFeatures(s.ctx, { modules: { tasks: false } })
    expect(await chaseOverdueInvoices(s.org.orgId)).toBe(0)
    await setFeatures(s.ctx, { modules: { tasks: true } })
    expect(await chaseOverdueInvoices(s.org.orgId)).toBe(1)
    expect(await chaseOverdueInvoices(s.org.orgId)).toBe(0)
    const open = await openTasks(s.org.orgId, "invoice", inv.id)
    expect(open[0]?.assigneeId).toBe(gio.id)
    await recordPayment(s.ctx, inv.id, { amount: "120", method: "bank_transfer", paidOn: today })
    expect(await openTasks(s.org.orgId, "invoice", inv.id)).toHaveLength(0)
  })
})
