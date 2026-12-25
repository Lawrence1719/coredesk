import "server-only"
import { inbox } from "@templates/approvals"
import { can } from "@templates/auth/guards"
import { formatMoney, today } from "@templates/core"
import { OPEN_STAGES, STAGE_LABELS } from "@templates/crm"
import { db } from "@templates/db"
import { customer, deal, expense, invoice, salesOrder, supplierBill } from "@templates/db/schema"
import { scopedAccess } from "@templates/db/scope"
import { invoiceState, STATE_LABELS } from "@templates/invoicing"
import { STATUS_LABELS } from "@templates/orders"
import { BILL_STATUS_LABELS, PAYABLE } from "@templates/payables"
import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm"
import type { Balance, Desk, Panels, Row } from "./types"

type Feed = {
  href: string
  label: string
  summary: () => Promise<number | Balance[]>
  rows: (open: boolean) => Promise<(Row & { createdAt: Date })[]>
}

// A mixed workspace can be backed by just one enabled page. Each source
// filters in SQL and contributes at most five records before the merge.
function combine(feeds: Feed[]): Pick<Panels, "summary" | "work" | "recent"> {
  async function list(open: boolean) {
    const batches = await Promise.all(feeds.map((f) => f.rows(open)))
    const rows = batches
      .flat()
      .sort((a, b) => (open ? 1 : -1) * (a.createdAt.getTime() - b.createdAt.getTime()))
      .slice(0, 5)
    return {
      href: feeds.length === 1 ? (open ? feeds[0]?.href : feeds[0]?.href.split("?")[0]) : undefined,
      empty: open ? "No open items right now." : "No records yet.",
      rows,
    }
  }
  return {
    summary: () =>
      Promise.all(
        feeds.map(async (f) => {
          const result = await f.summary()
          const n =
            typeof result === "number" ? result : result.reduce((sum, r) => sum + r.count, 0)
          return {
            label: f.label,
            value: String(n),
            href: f.href,
            ...(typeof result === "number" ? {} : { balances: result }),
          }
        }),
      ),
    work: () => list(true),
    recent: () => list(false),
  }
}

export function salesPanels({ orgId, allowed }: Desk): Panels {
  const feeds: Feed[] = []
  if (allowed.includes("/customers")) {
    const base = and(eq(customer.orgId, orgId), eq(customer.isCustomer, true))
    const leads = and(base, eq(customer.status, "lead"))
    feeds.push({
      label: "Leads",
      href: "/customers?status=lead",
      summary: () => db.$count(customer, leads),
      async rows(open) {
        const rows = await db
          .select({
            id: customer.id,
            title: customer.name,
            kind: customer.kind,
            status: customer.status,
            createdAt: customer.createdAt,
          })
          .from(customer)
          .where(open ? leads : base)
          .orderBy((open ? asc : desc)(customer.createdAt))
          .limit(5)
        return rows.map((c) => ({
          id: c.id,
          title: c.title,
          detail: c.kind === "person" ? "Contact" : "Company",
          value: c.status[0]?.toUpperCase() + c.status.slice(1),
          href: "/customers/" + c.id,
          createdAt: c.createdAt,
        }))
      },
    })
  }
  if (allowed.includes("/deals")) {
    const base = eq(deal.orgId, orgId)
    const active = and(base, inArray(deal.stage, [...OPEN_STAGES]))
    feeds.push({
      href: "/deals",
      label: "Open deals",
      summary: () => db.$count(deal, active),
      async rows(open) {
        const rows = await db
          .select({
            id: deal.id,
            title: deal.title,
            stage: deal.stage,
            createdAt: deal.createdAt,
            currency: deal.currency,
            value: deal.valueCents,
          })
          .from(deal)
          .where(open ? active : base)
          .orderBy((open ? asc : desc)(deal.createdAt))
          .limit(5)
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          detail: "Deal · " + STAGE_LABELS[r.stage],
          value: formatMoney(r.value, r.currency),
          href: "/deals",
          createdAt: r.createdAt,
        }))
      },
    })
  }
  if (allowed.includes("/orders")) {
    const base = eq(salesOrder.orgId, orgId)
    const confirmed = and(base, eq(salesOrder.status, "confirmed"))
    feeds.push({
      href: "/orders?status=confirmed",
      label: "To fulfill",
      summary: () => db.$count(salesOrder, confirmed),
      async rows(open) {
        const rows = await db
          .select({
            id: salesOrder.id,
            number: salesOrder.number,
            status: salesOrder.status,
            total: salesOrder.totalCents,
            currency: salesOrder.currency,
            createdAt: salesOrder.createdAt,
          })
          .from(salesOrder)
          .where(open ? confirmed : base)
          .orderBy((open ? asc : desc)(salesOrder.createdAt))
          .limit(5)
        return rows.map((o) => ({
          id: o.id,
          title: o.number ?? "Draft order",
          detail: "Order · " + STATUS_LABELS[o.status],
          value: formatMoney(o.total, o.currency),
          href: "/orders/" + o.id,
          createdAt: o.createdAt,
        }))
      },
    })
  }
  return {
    ...combine(feeds),
    async action() {
      if (allowed.includes("/orders") && (await can({ order: ["write"] }))) return "/orders/new"
      if (allowed.includes("/customers") && (await can({ customer: ["write"] })))
        return "/customers/new"
      return null
    },
  }
}

export async function financePanels(desk: Desk): Promise<Panels> {
  const { orgId, allowed, user } = desk
  const feeds: Feed[] = []
  const day = today(desk.features.business.timeZone)
  const receivable = sql`${invoice.totalCents} - ${invoice.amountPaidCents}`
  const owed = sql`${supplierBill.totalCents} - ${supplierBill.paidCents} - ${supplierBill.creditedCents}`
  function amounts(
    amount: ReturnType<typeof sql>,
    due?: typeof invoice.dueOn | typeof supplierBill.dueDate,
  ) {
    return {
      count: count(),
      cents: sql<number>`sum(${amount})`.mapWith(Number),
      overdueCents: due
        ? sql<number>`coalesce(sum(${amount}) filter (where ${due} < ${day}),0)`.mapWith(Number)
        : sql<number>`0`,
    }
  }
  const bills = allowed.includes("/payables")
  const expenses = allowed.includes("/expenses")
  if (allowed.includes("/invoices")) {
    const base = and(eq(invoice.orgId, orgId), eq(invoice.kind, "invoice"))
    const outstanding = and(
      base,
      eq(invoice.status, "sent"),
      gt(invoice.totalCents, invoice.amountPaidCents),
    )
    feeds.push({
      href: "/invoices?state=unpaid",
      label: "Unpaid invoices",
      summary: () =>
        db
          .select({ currency: invoice.currency, ...amounts(receivable, invoice.dueOn) })
          .from(invoice)
          .where(outstanding)
          .groupBy(invoice.currency)
          .orderBy(asc(invoice.currency)),
      async rows(open) {
        const rows = await db
          .select({
            id: invoice.id,
            kind: invoice.kind,
            number: invoice.number,
            status: invoice.status,
            dueOn: invoice.dueOn,
            totalCents: invoice.totalCents,
            amountPaidCents: invoice.amountPaidCents,
            currency: invoice.currency,
            createdAt: invoice.createdAt,
          })
          .from(invoice)
          .where(open ? outstanding : base)
          .orderBy((open ? asc : desc)(invoice.createdAt))
          .limit(5)
        return rows.map((i) => ({
          id: i.id,
          title: i.number ?? "Draft invoice",
          detail:
            "Invoice · " +
            STATE_LABELS[invoiceState(i, day)] +
            (open && i.dueOn ? " · Due " + i.dueOn : ""),
          value: formatMoney(i.totalCents - (open ? i.amountPaidCents : 0), i.currency),
          href: "/invoices/" + i.id,
          createdAt: i.createdAt,
        }))
      },
    })
  }
  if (bills) {
    const base = eq(supplierBill.orgId, orgId)
    const payable = and(base, inArray(supplierBill.status, PAYABLE))
    feeds.push({
      href: "/payables/bills?status=payable",
      label: "Bills to pay",
      summary: () =>
        db
          .select({ currency: supplierBill.currency, ...amounts(owed, supplierBill.dueDate) })
          .from(supplierBill)
          .where(payable)
          .groupBy(supplierBill.currency)
          .orderBy(asc(supplierBill.currency)),
      async rows(open) {
        const rows = await db
          .select({
            id: supplierBill.id,
            number: supplierBill.number,
            dueDate: supplierBill.dueDate,
            status: supplierBill.status,
            total: supplierBill.totalCents,
            paid: supplierBill.paidCents,
            credited: supplierBill.creditedCents,
            currency: supplierBill.currency,
            createdAt: supplierBill.createdAt,
          })
          .from(supplierBill)
          .where(open ? payable : base)
          .orderBy((open ? asc : desc)(supplierBill.createdAt))
          .limit(5)
        return rows.map((b) => ({
          id: b.id,
          title: b.number,
          detail:
            "Bill · " +
            BILL_STATUS_LABELS[b.status] +
            (open ? ` · ${b.dueDate < day ? "Overdue" : "Due"} ${b.dueDate}` : ""),
          value: formatMoney(b.total - (open ? b.paid + b.credited : 0), b.currency),
          href: "/payables/bills/" + b.id,
          createdAt: b.createdAt,
        }))
      },
    })
  }
  if (expenses) {
    const all = await can({ expense: ["read"] })
    const base = and(eq(expense.orgId, orgId), all ? undefined : eq(expense.submittedBy, user.id))
    const submitted = and(base, eq(expense.status, "submitted"))
    feeds.push({
      href: "/expenses?status=submitted",
      label: all ? "Pending expenses" : "My pending expenses",
      summary: () =>
        db
          .select({ currency: expense.currency, ...amounts(sql`${expense.amountCents}`) })
          .from(expense)
          .where(submitted)
          .groupBy(expense.currency)
          .orderBy(asc(expense.currency)),
      async rows(open) {
        const rows = await db
          .select({
            id: expense.id,
            title: expense.description,
            status: expense.status,
            amount: expense.amountCents,
            currency: expense.currency,
            createdAt: expense.createdAt,
          })
          .from(expense)
          .where(open ? submitted : base)
          .orderBy((open ? asc : desc)(expense.createdAt))
          .limit(5)
        return rows.map((e) => ({
          id: e.id,
          title: e.title,
          detail: "Expense · " + e.status,
          value: formatMoney(e.amount, e.currency),
          href: "/expenses/" + e.id,
          createdAt: e.createdAt,
        }))
      },
    })
  }
  // Direct charges have no site key. Like the cash report, never expose
  // organization-wide collections to a site-scoped operator.
  if (
    (allowed.includes("/bookings") || allowed.includes("/memberships")) &&
    !(await scopedAccess(desk, "pos.read")).scoped
  ) {
    for (const source of ["booking", "membership"] as const) {
      const path = source === "booking" ? "/bookings" : "/memberships"
      if (!allowed.includes(path)) continue
      const openCharges = sql`from service_balance where org_id=${orgId} and source=${source}
        and paid_via='later' and paid_cents<total_cents`
      const totals = await db.execute<{ currency: string; n: number; cents: string }>(sql`
        select currency,count(*)::int as n,sum(total_cents-paid_cents) as cents
        ${openCharges} group by currency order by currency`)
      if (!totals.length) continue
      feeds.push({
        href: path + "?payments=open#collections",
        label: source === "booking" ? "Unpaid bookings" : "Unpaid membership periods",
        summary: async () =>
          totals.map((r) => ({
            currency: r.currency,
            count: r.n,
            cents: Number(r.cents),
            overdueCents: 0,
          })),
        async rows(open) {
          if (!open) return []
          const rows = await db.execute<{
            ref_id: string
            parent_id: string
            customer_name: string
            currency: string
            cents: string
            created_at: string
          }>(sql`
            select ref_id,parent_id,customer_name,currency,total_cents-paid_cents as cents,created_at
            ${openCharges} order by created_at,ref_id limit 5`)
          return rows.map((r) => ({
            id: r.ref_id,
            title: r.customer_name,
            detail: source === "booking" ? "Booking · Balance due" : "Membership · Balance due",
            value: formatMoney(Number(r.cents), r.currency),
            href: path + "/" + r.parent_id + "#payment-" + r.ref_id,
            createdAt: new Date(r.created_at),
          }))
        },
      })
    }
  }
  return {
    ...combine(feeds),
    approvals:
      bills || expenses
        ? async () => {
            const assigned = await inbox(desk)
            const review = assigned.filter(
              (r) =>
                (bills && r.docType === "supplier_bill") || (expenses && r.docType === "expense"),
            ).length
            return { review, execution: 0, ready: 0 }
          }
        : undefined,
    async action() {
      if (allowed.includes("/invoices") && (await can({ invoice: ["write"] })))
        return "/invoices/new"
      if (bills && (await can({ payable: ["write"] }))) return "/payables/bills/new"
      return expenses ? "/expenses" : null
    },
  }
}
