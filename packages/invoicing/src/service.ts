import "server-only"

import { randomBytes } from "node:crypto"
import { audit } from "@templates/audit"
import { integrationEnabled } from "@templates/core/modules"
import { db, tableOrder } from "@templates/db"
import { preferredAddress } from "@templates/db/address"
import {
  customer,
  type Invoice,
  invoice,
  invoiceLine,
  invoiceSettings,
  moneyEntry,
  organization,
  payment,
  salesOrder,
  salesOrderEvent,
  user,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { documentDetails, getFeatures, moduleEnabled } from "@templates/features"
import { recordMoney } from "@templates/ledger"
import { appUrl, membersWithRole, notify, renderEmail, sendEmail } from "@templates/notifications"
import { announceTask, closeSourceTasks, raiseTask } from "@templates/tasks"
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { z } from "zod"

import {
  addDays,
  computeTotals,
  fieldErrors,
  formatMoney,
  formatNumber,
  type InvoiceFilter,
  type InvoiceInput,
  type InvoiceKind,
  invoiceFilterSchema,
  invoiceInputSchema,
  type PaymentInput,
  paymentInputSchema,
  type SettingsInput,
  settingsInputSchema,
  today,
} from "./definitions"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type InvoicingContext = { orgId: string; user: { id: string; name: string; email: string } }

export class InvoiceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export const PAGE_SIZE = 25

const isUuid = (s: string) => z.uuid().safeParse(s).success
const notFound = () => new InvoiceError("Not found", 404)
const conflict = (m: string) => new InvoiceError(m, 409)

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (!r.success)
    throw new InvoiceError("Please fix the highlighted fields.", 400, fieldErrors(r.error))
  return r.data
}

const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
const label = (inv: Pick<Invoice, "kind" | "number">) =>
  inv.number ?? (inv.kind === "quote" ? "draft quote" : "draft invoice")

// ---------- Settings ----------

export async function getSettings(ctx: Pick<InvoicingContext, "orgId">, t: Tx | typeof db = db) {
  await t.insert(invoiceSettings).values({ orgId: ctx.orgId }).onConflictDoNothing()
  const [row] = await t.select().from(invoiceSettings).where(eq(invoiceSettings.orgId, ctx.orgId))
  if (!row) throw new Error("settings missing")
  return row
}

export async function updateSettings(ctx: InvoicingContext, input: SettingsInput) {
  const before = await getSettings(ctx)
  const { defaultTaxRate, ...v } = parse(settingsInputSchema, input)
  // Numbers only move forward, so a number can never be handed out twice.
  const errors: Record<string, string> = {}
  if (v.nextInvoiceNumber < before.nextInvoiceNumber)
    errors.nextInvoiceNumber = `Can't go below ${before.nextInvoiceNumber}`
  if (v.nextQuoteNumber < before.nextQuoteNumber)
    errors.nextQuoteNumber = `Can't go below ${before.nextQuoteNumber}`
  if (Object.keys(errors).length)
    throw new InvoiceError("Please fix the highlighted fields.", 400, errors)
  const [row] = await db
    .update(invoiceSettings)
    .set({ ...v, defaultTaxRateBp: defaultTaxRate })
    .where(eq(invoiceSettings.orgId, ctx.orgId))
    .returning()
  await audit(ctx, "invoice_settings.updated", "Updated invoice settings")
  return row
}

// ---------- Lookups (always scoped to ctx.orgId) ----------

async function ownInvoice(ctx: Pick<InvoicingContext, "orgId">, id: string) {
  if (!isUuid(id)) throw notFound()
  const [row] = await db
    .select()
    .from(invoice)
    .where(and(eq(invoice.id, id), eq(invoice.orgId, ctx.orgId)))
  if (!row) throw notFound()
  return row
}

async function assertCustomer(
  ctx: Pick<InvoicingContext, "orgId">,
  customerId: string,
  t: Tx | typeof db = db,
) {
  const [c] = await t
    .select({ id: customer.id })
    .from(customer)
    .where(and(eq(customer.id, customerId), eq(customer.orgId, ctx.orgId)))
  if (!c)
    throw new InvoiceError("Please fix the highlighted fields.", 400, {
      customerId: "Choose a customer from the list",
    })
}

/** Customers for the picker. */
export async function invoiceCustomers(ctx: Pick<InvoicingContext, "orgId">) {
  return db
    .select({
      id: customer.id,
      businessRef: customer.businessRef,
      name: customer.name,
      email: customer.email,
    })
    .from(customer)
    .where(and(eq(customer.orgId, ctx.orgId), ne(customer.status, "inactive")))
    .orderBy(asc(customer.name))
    .limit(2000)
}

// ---------- Listing ----------

/** SQL for each list filter, matching invoiceState(). */
function stateWhere(state: string, todayStr: string): SQL | undefined {
  const balance = sql`${invoice.amountPaidCents} < ${invoice.totalCents}`
  switch (state) {
    case "draft":
    case "void":
    case "accepted":
    case "declined":
      return eq(invoice.status, state)
    case "sent":
      return eq(invoice.status, "sent")
    case "paid":
      return and(
        eq(invoice.status, "sent"),
        sql`${invoice.amountPaidCents} >= ${invoice.totalCents}`,
      )
    case "unpaid":
      return and(eq(invoice.kind, "invoice"), eq(invoice.status, "sent"), balance)
    case "open":
      return and(
        eq(invoice.status, "sent"),
        balance,
        or(isNull(invoice.dueOn), gte(invoice.dueOn, todayStr)),
      )
    case "overdue":
      return and(eq(invoice.status, "sent"), balance, lt(invoice.dueOn, todayStr))
  }
}

export async function listInvoices(
  ctx: Pick<InvoicingContext, "orgId">,
  f: InvoiceFilter = {},
  todayStr = today(),
) {
  const filter = invoiceFilterSchema.parse(f)
  const where: SQL[] = [eq(invoice.orgId, ctx.orgId), eq(invoice.kind, filter.kind)]
  if (filter.state) {
    const s = stateWhere(filter.state, todayStr)
    if (s) where.push(s)
  }
  if (filter.customer) where.push(eq(invoice.customerId, filter.customer))
  if (filter.q) {
    const term = likeTerm(filter.q)
    const search = or(ilike(invoice.number, term), ilike(customer.name, term))
    if (search) where.push(search)
  }
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: invoice.id,
        kind: invoice.kind,
        number: invoice.number,
        status: invoice.status,
        issueDate: invoice.issueDate,
        dueOn: invoice.dueOn,
        currency: invoice.currency,
        totalCents: invoice.totalCents,
        amountPaidCents: invoice.amountPaidCents,
        customerId: invoice.customerId,
        customerName: customer.name,
      })
      .from(invoice)
      .innerJoin(customer, eq(customer.id, invoice.customerId))
      .where(and(...where))
      .orderBy(
        ...tableOrder(
          filter.sort,
          {
            number: invoice.number,
            customer: customer.name,
            issued: invoice.issueDate,
            due: invoice.dueOn,
            amount: sql`case when ${invoice.kind} = 'invoice' and ${invoice.status} <> 'draft' then ${invoice.totalCents}-${invoice.amountPaidCents} else ${invoice.totalCents} end`,
          },
          desc(invoice.issueDate),
          desc(invoice.createdAt),
          desc(invoice.id),
        ),
      )
      .limit(PAGE_SIZE)
      .offset((filter.page - 1) * PAGE_SIZE),
    db
      .select({ n: count() })
      .from(invoice)
      .innerJoin(customer, eq(customer.id, invoice.customerId))
      .where(and(...where)),
  ])
  return { rows, total: total?.n ?? 0, page: filter.page, pageSize: PAGE_SIZE, filter }
}

/** Money owed, overdue and collected in the last 30 days, per currency. */
export async function invoiceSummary(ctx: Pick<InvoicingContext, "orgId">, todayStr = today()) {
  const balance =
    sql<number>`coalesce(sum(${invoice.totalCents} - ${invoice.amountPaidCents}), 0)::bigint`.mapWith(
      Number,
    )
  const open = and(
    eq(invoice.orgId, ctx.orgId),
    eq(invoice.kind, "invoice"),
    eq(invoice.status, "sent"),
    sql`${invoice.amountPaidCents} < ${invoice.totalCents}`,
  )
  const [outstanding, overdue, collected] = await Promise.all([
    db
      .select({ currency: invoice.currency, cents: balance })
      .from(invoice)
      .where(open)
      .groupBy(invoice.currency),
    db
      .select({ currency: invoice.currency, cents: balance, n: count() })
      .from(invoice)
      .where(and(open, lt(invoice.dueOn, todayStr)))
      .groupBy(invoice.currency),
    db
      .select({
        currency: invoice.currency,
        cents: sql<number>`coalesce(sum(${payment.amountCents}), 0)::bigint`.mapWith(Number),
      })
      .from(payment)
      .innerJoin(invoice, eq(invoice.id, payment.invoiceId))
      .where(
        and(
          eq(payment.orgId, ctx.orgId),
          gte(payment.paidOn, addDays(todayStr, -29)),
          lte(payment.paidOn, todayStr),
        ),
      )
      .groupBy(invoice.currency),
  ])
  return { outstanding, overdue, collected }
}

async function sourceOrder(t: Tx | typeof db, orgId: string, id: string) {
  const [row] = await t
    .select({ id: salesOrder.id, number: salesOrder.number })
    .from(salesOrder)
    .where(and(eq(salesOrder.orgId, orgId), eq(salesOrder.invoiceId, id)))
  return row ?? null
}

export async function getInvoice(ctx: Pick<InvoicingContext, "orgId">, id: string) {
  const inv = await ownInvoice(ctx, id)
  const [cust, lines, payments, settings, converted, order] = await Promise.all([
    db
      .select({
        id: customer.id,
        name: customer.name,
        email: customer.email,
        address: customer.address,
        addressBook: customer.addressBook,
      })
      .from(customer)
      .where(and(eq(customer.id, inv.customerId), eq(customer.orgId, inv.orgId)))
      .then((r) => r[0] ?? null),
    db
      .select()
      .from(invoiceLine)
      .where(and(eq(invoiceLine.invoiceId, inv.id), eq(invoiceLine.orgId, ctx.orgId)))
      .orderBy(asc(invoiceLine.position)),
    db
      .select({
        id: payment.id,
        amountCents: payment.amountCents,
        paidOn: payment.paidOn,
        method: payment.method,
        reference: payment.reference,
        note: payment.note,
        createdAt: payment.createdAt,
        recordedBy: user.name,
      })
      .from(payment)
      .leftJoin(user, eq(user.id, payment.createdBy))
      .where(and(eq(payment.invoiceId, inv.id), eq(payment.orgId, ctx.orgId)))
      .orderBy(desc(payment.paidOn), desc(payment.createdAt)),
    getSettings(ctx),
    // The invoice made from this quote, if any.
    inv.kind === "quote"
      ? db
          .select({ id: invoice.id, number: invoice.number })
          .from(invoice)
          .where(
            and(
              eq(invoice.sourceQuoteId, inv.id),
              eq(invoice.orgId, ctx.orgId),
              ne(invoice.status, "void"),
            ),
          )
          .then((r) => r[0] ?? null)
      : null,
    inv.kind === "invoice" ? sourceOrder(db, ctx.orgId, id) : null,
  ])
  return {
    invoice: inv,
    customer: cust
      ? {
          id: cust.id,
          name: cust.name,
          email: cust.email,
          address:
            inv.status === "draft"
              ? (preferredAddress(cust.addressBook, "billing") ?? cust.address)
              : inv.billingAddress,
        }
      : null,
    lines,
    payments,
    settings,
    convertedTo: converted,
    sourceOrder: order,
  }
}

// ---------- Drafts ----------

function linesFrom(v: z.output<typeof invoiceInputSchema>) {
  return computeTotals(
    v.lines.map((l) => ({
      description: l.description,
      quantityMilli: l.quantity,
      unitPriceCents: l.unitPrice,
      taxRateBp: l.taxRate,
    })),
  )
}

export async function createDraft(
  ctx: InvoicingContext,
  kind: InvoiceKind,
  input: InvoiceInput,
  transaction?: Tx,
) {
  const v = parse(invoiceInputSchema, input)
  const totals = linesFrom(v)
  const insert = async (tx: Tx) => {
    // Drafts also originate in Bookings, Jobs and Memberships, outside invoice routes.
    if (!(await getFeatures(ctx.orgId, tx)).modules.invoicing)
      throw conflict("Enable Invoicing before creating an invoice or quote.")
    await assertCustomer(ctx, v.customerId, tx)
    const [row] = await tx
      .insert(invoice)
      .values({
        orgId: ctx.orgId,
        kind,
        customerId: v.customerId,
        issueDate: v.issueDate ?? today(),
        dueOn: v.dueOn,
        currency: v.currency,
        notes: v.notes,
        terms: v.terms,
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!row) throw new Error("insert failed")
    await tx.insert(invoiceLine).values(
      totals.lines.map((l, position) => ({
        ...l,
        position,
        orgId: ctx.orgId,
        invoiceId: row.id,
      })),
    )
    return row
  }
  return transaction ? insert(transaction) : db.transaction(insert)
}

export async function updateDraft(ctx: InvoicingContext, id: string, input: InvoiceInput) {
  const before = await ownInvoice(ctx, id)
  if (before.status !== "draft")
    throw conflict("Only drafts can be edited. Void it and make a copy instead.")
  const v = parse(invoiceInputSchema, input)
  if (v.customerId !== before.customerId) await assertCustomer(ctx, v.customerId)
  const totals = linesFrom(v)
  return db.transaction(async (tx) => {
    if (await sourceOrder(tx, ctx.orgId, id)) {
      const original = await tx
        .select()
        .from(invoiceLine)
        .where(and(eq(invoiceLine.invoiceId, id), eq(invoiceLine.orgId, ctx.orgId)))
        .orderBy(asc(invoiceLine.position))
      if (
        v.customerId !== before.customerId ||
        v.currency !== before.currency ||
        original.length !== totals.lines.length ||
        original.some((line, index) => {
          const next = totals.lines[index]
          return (
            !next ||
            line.description !== next.description ||
            line.quantityMilli !== next.quantityMilli ||
            line.unitPriceCents !== next.unitPriceCents ||
            line.taxRateBp !== next.taxRateBp
          )
        })
      )
        throw conflict(
          "The customer, currency and items come from the sales order. Discard this draft before changing the order.",
        )
    }
    const [row] = await tx
      .update(invoice)
      .set({
        customerId: v.customerId,
        issueDate: v.issueDate ?? before.issueDate,
        dueOn: v.dueOn,
        currency: v.currency,
        notes: v.notes,
        terms: v.terms,
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
      })
      .where(and(eq(invoice.id, id), eq(invoice.orgId, ctx.orgId), eq(invoice.status, "draft")))
      .returning()
    if (!row) throw conflict("Only drafts can be edited.")
    await tx.delete(invoiceLine).where(eq(invoiceLine.invoiceId, id))
    await tx
      .insert(invoiceLine)
      .values(
        totals.lines.map((l, position) => ({ ...l, position, orgId: ctx.orgId, invoiceId: id })),
      )
    return row
  })
}

export async function deleteDraft(ctx: InvoicingContext, id: string) {
  const inv = await ownInvoice(ctx, id)
  if (inv.status !== "draft") throw conflict("Sent documents can't be deleted. Void it instead.")
  await db.transaction(async (tx) => {
    // Detach first for the composite FK. If a concurrent send won, roll everything back.
    const links = await tx
      .update(salesOrder)
      .set({ invoiceId: null })
      .where(and(eq(salesOrder.invoiceId, id), eq(salesOrder.orgId, ctx.orgId)))
      .returning({ id: salesOrder.id })
    const [removed] = await tx
      .delete(invoice)
      .where(and(eq(invoice.id, id), eq(invoice.orgId, ctx.orgId), eq(invoice.status, "draft")))
      .returning({ id: invoice.id })
    if (!removed) throw conflict("This draft has already been sent or removed.")
    for (const link of links)
      await tx.insert(salesOrderEvent).values({
        orgId: ctx.orgId,
        orderId: link.id,
        kind: "note",
        body: `${ctx.user.name} discarded the draft invoice`,
        createdBy: ctx.user.id,
      })
  })
}

/** A new draft with the same customer and lines, dated today. */
export async function duplicateInvoice(ctx: InvoicingContext, id: string, asKind?: InvoiceKind) {
  const { invoice: src, lines, settings } = await getInvoice(ctx, id)
  const kind = asKind ?? src.kind
  const issue = today()
  const row = await createDraft(ctx, kind, {
    customerId: src.customerId,
    issueDate: issue,
    dueOn: addDays(issue, settings.defaultDueDays),
    currency: src.currency as InvoiceInput["currency"],
    notes: src.notes,
    terms: src.terms,
    lines: lines.map((l) => ({
      description: l.description,
      quantity: String(l.quantityMilli / 1000),
      unitPrice: (l.unitPriceCents / 100).toFixed(2),
      taxRate: String(l.taxRateBp / 100),
    })),
  })
  return row
}

// ---------- Sending ----------

const newToken = () => randomBytes(18).toString("base64url") // 24 chars, 144 bits

/**
 * Finalizes a draft: gives it the next number, locks it and creates the
 * customer's view link. Optionally emails the customer.
 */
export async function sendInvoice(
  ctx: InvoicingContext,
  id: string,
  opts: { email?: boolean; expectedUpdatedAt?: string } = {},
) {
  if (!isUuid(id)) throw notFound()
  const sent = await db.transaction(async (tx) => {
    const [draft] = await tx
      .select()
      .from(invoice)
      .where(and(eq(invoice.id, id), eq(invoice.orgId, ctx.orgId)))
      .for("update")
    if (!draft) throw notFound()
    if (draft.status !== "draft") throw conflict("This has already been sent.")
    if (
      opts.expectedUpdatedAt !== undefined &&
      draft.updatedAt.toISOString() !== opts.expectedUpdatedAt
    )
      throw conflict("The draft changed. Refresh and review it before sending.")
    const [party] = await tx
      .select({ address: customer.address, addressBook: customer.addressBook })
      .from(customer)
      .where(and(eq(customer.orgId, ctx.orgId), eq(customer.id, draft.customerId)))
    if (!party) throw notFound()
    const { documents } = await getFeatures(ctx.orgId, tx)
    const isQuote = draft.kind === "quote"
    await getSettings(ctx, tx)
    // Row-locks the settings so two sends can't take the same number.
    const [seq] = await tx
      .update(invoiceSettings)
      .set(
        isQuote
          ? { nextQuoteNumber: sql`${invoiceSettings.nextQuoteNumber} + 1` }
          : { nextInvoiceNumber: sql`${invoiceSettings.nextInvoiceNumber} + 1` },
      )
      .where(eq(invoiceSettings.orgId, ctx.orgId))
      .returning()
    if (!seq) throw new Error("settings missing")
    const n = (isQuote ? seq.nextQuoteNumber : seq.nextInvoiceNumber) - 1
    const [row] = await tx
      .update(invoice)
      .set({
        status: "sent",
        billingAddress: preferredAddress(party.addressBook, "billing") ?? party.address,
        issuerDetails: documentDetails(documents, seq.businessDetails),
        number: formatNumber(isQuote ? seq.quotePrefix : seq.invoicePrefix, n),
        // An invoice without a due date is due on receipt.
        dueOn: draft.dueOn ?? (isQuote ? null : draft.issueDate),
        sentAt: new Date(),
        publicToken: newToken(),
      })
      .where(and(eq(invoice.id, id), eq(invoice.orgId, ctx.orgId), eq(invoice.status, "draft")))
      .returning()
    if (!row) throw conflict("This has already been sent.")
    return row
  })

  await audit(ctx, `${sent.kind}.sent`, `Sent ${sent.kind} ${sent.number}`, {
    target: { type: "invoice", id },
  })
  const emailed = opts.email ? await emailCustomer(ctx, sent, "new") : false
  return { invoice: sent, emailed }
}

/** Emails a payment reminder for a sent invoice with money still owed. */
export async function remindInvoice(ctx: InvoicingContext, id: string) {
  const inv = await ownInvoice(ctx, id)
  if (inv.kind !== "invoice" || inv.status !== "sent" || inv.amountPaidCents >= inv.totalCents)
    throw conflict("Only unpaid invoices get reminders.")
  const emailed = await emailCustomer(ctx, inv, "reminder")
  if (!emailed) throw conflict("Add an email address to the customer first.")
  await audit(ctx, "invoice.reminded", `Sent a reminder for ${inv.number}`, {
    target: { type: "invoice", id },
  })
  return { emailed }
}

async function emailCustomer(ctx: InvoicingContext, inv: Invoice, why: "new" | "reminder") {
  const [[c], [org], settings] = await Promise.all([
    db
      .select({ name: customer.name, email: customer.email })
      .from(customer)
      .where(and(eq(customer.id, inv.customerId), eq(customer.orgId, inv.orgId))),
    db.select({ name: organization.name }).from(organization).where(eq(organization.id, ctx.orgId)),
    getSettings(ctx),
  ])
  if (!c?.email || !inv.publicToken) return false
  const from = settings.businessName ?? org?.name ?? "Us"
  const kind = inv.kind === "quote" ? "quote" : "invoice"
  const owed = formatMoney(inv.totalCents - inv.amountPaidCents, inv.currency)
  const subject =
    why === "reminder"
      ? `Reminder: invoice ${inv.number} (${owed} due)`
      : `${kind === "quote" ? "Quote" : "Invoice"} ${inv.number} from ${from}`
  try {
    await sendEmail({
      to: c.email,
      ...renderEmail({
        subject,
        heading: subject,
        paragraphs: [
          `Hi ${c.name},`,
          why === "reminder"
            ? `This is a friendly reminder that ${owed} is due${inv.dueOn ? ` (due ${inv.dueOn})` : ""}.`
            : `Here is your ${kind} for ${formatMoney(inv.totalCents, inv.currency)}.`,
        ],
        action: { label: `View ${kind}`, url: appUrl(`/i/${inv.publicToken}`) },
        footer: `Sent by ${from}.`,
      }),
    })
    return true
  } catch (e) {
    console.error("[invoicing] email failed", e)
    return false
  }
}

// ---------- Quotes ----------

export async function setQuoteStatus(
  ctx: InvoicingContext,
  id: string,
  status: "accepted" | "declined",
) {
  const q = await ownInvoice(ctx, id)
  if (
    q.kind !== "quote" ||
    (q.status !== "sent" && q.status !== "accepted" && q.status !== "declined")
  )
    throw conflict("Only sent quotes can be accepted or declined.")
  if (q.status === status) return q
  const [row] = await db
    .update(invoice)
    .set({ status })
    .where(and(eq(invoice.id, id), eq(invoice.orgId, ctx.orgId)))
    .returning()
  await audit(ctx, `quote.${status}`, `Marked quote ${q.number} as ${status}`, {
    target: { type: "invoice", id },
  })
  if (status === "accepted") {
    const leads = await membersWithRole(ctx.orgId, ["owner", "admin"])
    await notify({
      orgId: ctx.orgId,
      to: [...leads, ...(q.createdBy ? [q.createdBy] : [])].filter((u) => u !== ctx.user.id),
      type: "quote.accepted",
      title: `Quote ${q.number} accepted (${formatMoney(q.totalCents, q.currency)})`,
      link: `/invoices/${id}`,
    })
  }
  return row
}

/** Turns a sent quote into a draft invoice (once). Marks the quote accepted. */
export async function convertQuote(ctx: InvoicingContext, id: string) {
  const { invoice: q, convertedTo } = await getInvoice(ctx, id)
  if (q.kind !== "quote" || (q.status !== "sent" && q.status !== "accepted"))
    throw conflict("Only sent or accepted quotes can become invoices.")
  if (convertedTo) return ownInvoice(ctx, convertedTo.id)
  const draft = await duplicateInvoice(ctx, id, "invoice")
  const [row] = await db
    .update(invoice)
    .set({ sourceQuoteId: q.id })
    .where(eq(invoice.id, draft.id))
    .returning()
  if (q.status === "sent") await setQuoteStatus(ctx, id, "accepted")
  return row ?? draft
}

// ---------- Void ----------

export async function voidInvoice(ctx: InvoicingContext, id: string) {
  const inv = await ownInvoice(ctx, id)
  if (inv.status === "draft") throw conflict("Drafts can simply be deleted.")
  if (inv.status === "void") return inv
  if (inv.amountPaidCents > 0) throw conflict("Remove its payments (refund them) before voiding.")
  const [row] = await db
    .update(invoice)
    .set({ status: "void", voidedAt: new Date() })
    .where(
      and(
        eq(invoice.id, id),
        eq(invoice.orgId, ctx.orgId),
        eq(invoice.amountPaidCents, 0),
        ne(invoice.status, "void"),
      ),
    )
    .returning()
  if (!row) throw conflict("This document changed. Refresh and check its payments before voiding.")
  if (integrationEnabled((await getFeatures(ctx.orgId)).modules, "invoicing.collections"))
    await closeSourceTasks(ctx.orgId, { type: "invoice", id })
  await audit(ctx, `${inv.kind}.voided`, `Voided ${inv.kind} ${inv.number}`, {
    target: { type: "invoice", id },
  })
  return row
}

// ---------- Payments ----------

export async function recordPayment(ctx: InvoicingContext, invoiceId: string, input: PaymentInput) {
  await ownInvoice(ctx, invoiceId)
  const v = parse(paymentInputSchema, input)
  if (v.paidOn && v.paidOn > addDays(today(), 1))
    throw new InvoiceError("Please fix the highlighted fields.", 400, {
      paidOn: "Can't be in the future",
    })

  const result = await db.transaction(async (tx) => {
    // Lock the invoice so two payments recorded at once can't overpay it.
    const [inv] = await tx
      .select()
      .from(invoice)
      .where(and(eq(invoice.id, invoiceId), eq(invoice.orgId, ctx.orgId)))
      .for("update")
    if (!inv) throw notFound()
    if (v.paymentId) {
      const [saved] = await tx
        .select()
        .from(payment)
        .where(and(eq(payment.orgId, ctx.orgId), eq(payment.id, v.paymentId)))
      if (saved) {
        if (
          saved.invoiceId !== inv.id ||
          saved.amountCents !== v.amount ||
          saved.paidOn !== v.paidOn ||
          saved.method !== v.method ||
          saved.reference !== v.reference ||
          saved.note !== v.note
        )
          throw conflict(
            "This payment was recorded with different details. Refresh and check the payments.",
          )
        return { payment: saved, invoice: inv, replay: true }
      }
      // A correction removes the payment but not the append-only ledger entry.
      const [removed] = await tx
        .select({ id: moneyEntry.id })
        .from(moneyEntry)
        .where(
          and(
            eq(moneyEntry.orgId, ctx.orgId),
            eq(moneyEntry.refType, "invoice_payment"),
            eq(moneyEntry.refId, v.paymentId),
          ),
        )
        .limit(1)
      if (removed)
        throw conflict("This payment was already removed. Refresh before recording a new payment.")
    }
    if (inv.kind !== "invoice" || inv.status !== "sent")
      throw conflict("Payments go on sent invoices only.")
    const balance = inv.totalCents - inv.amountPaidCents
    if (v.expectedBalanceCents !== undefined && balance !== v.expectedBalanceCents)
      throw conflict(
        "The balance changed. Refresh and check the payments before recording another payment.",
      )
    if (v.amount > balance)
      throw new InvoiceError("Please fix the highlighted fields.", 400, {
        amount: `Only ${formatMoney(balance, inv.currency)} is owed`,
      })
    const [p] = await tx
      .insert(payment)
      .values({
        id: v.paymentId,
        orgId: ctx.orgId,
        invoiceId,
        amountCents: v.amount,
        paidOn: v.paidOn ?? today(),
        method: v.method,
        reference: v.reference,
        note: v.note,
        createdBy: ctx.user.id,
      })
      .onConflictDoNothing({ target: payment.id })
      .returning()
    if (!p) throw conflict("This payment ID is already in use. Refresh and check the payments.")
    const [updated] = await tx
      .update(invoice)
      .set({ amountPaidCents: sql`${invoice.amountPaidCents} + ${v.amount}` })
      .where(eq(invoice.id, invoiceId))
      .returning()
    // Money in, in the same transaction, so the ledger and the invoice always agree.
    await recordMoney(tx, {
      orgId: ctx.orgId,
      amountCents: v.amount,
      currency: inv.currency,
      source: "invoice",
      refType: "invoice_payment",
      refId: p.id,
      customerId: inv.customerId,
      memo: inv.number,
      createdBy: ctx.user.id,
    })
    // Paid in full: nobody needs to chase it any more.
    if (
      (updated?.amountPaidCents ?? 0) >= inv.totalCents &&
      integrationEnabled((await getFeatures(ctx.orgId, tx)).modules, "invoicing.collections")
    )
      await closeSourceTasks(ctx.orgId, { type: "invoice", id: inv.id }, tx)
    // Announce it once: when this payment is the one that settles it.
    if (inv.amountPaidCents < inv.totalCents && (updated?.amountPaidCents ?? 0) >= inv.totalCents)
      await emit(tx, {
        orgId: ctx.orgId,
        type: "invoice.paid",
        payload: {
          invoiceId: inv.id,
          customerId: inv.customerId,
          totalCents: inv.totalCents,
          currency: inv.currency,
        },
        ref: { type: "invoice", id: inv.id },
        actorId: ctx.user.id,
      })
    return { payment: p, invoice: updated ?? inv, replay: false }
  })

  if (result.replay) return result
  const inv = result.invoice
  await audit(
    ctx,
    "payment.recorded",
    `Recorded ${formatMoney(v.amount, inv.currency)} on ${inv.number}`,
    {
      target: { type: "invoice", id: invoiceId },
    },
  )
  if (inv.amountPaidCents >= inv.totalCents) {
    const leads = await membersWithRole(ctx.orgId, ["owner", "admin"])
    await notify({
      orgId: ctx.orgId,
      to: leads.filter((u) => u !== ctx.user.id),
      type: "invoice.paid",
      title: `Paid: ${inv.number} (${formatMoney(inv.totalCents, inv.currency)})`,
      link: `/invoices/${invoiceId}`,
    })
  }
  return result
}

/** Removes a payment (e.g. recorded by mistake, or refunded). Callers check `payment: ["delete"]`. */
export async function deletePayment(ctx: InvoicingContext, paymentId: string) {
  if (!isUuid(paymentId)) throw notFound()
  const done = await db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(payment)
      .where(and(eq(payment.id, paymentId), eq(payment.orgId, ctx.orgId)))
    if (!p) throw notFound()
    const [inv] = await tx
      .select()
      .from(invoice)
      .where(and(eq(invoice.id, p.invoiceId), eq(invoice.orgId, ctx.orgId)))
      .for("update")
    if (!inv) throw notFound()
    const [removed] = await tx
      .delete(payment)
      .where(and(eq(payment.id, p.id), eq(payment.orgId, ctx.orgId)))
      .returning({ id: payment.id })
    if (!removed) throw conflict("This payment was already removed. Refresh the invoice.")
    await tx
      .update(invoice)
      .set({ amountPaidCents: sql`${invoice.amountPaidCents} - ${p.amountCents}` })
      .where(eq(invoice.id, inv.id))
    // The ledger is append-only: the money going back out is a negative entry.
    await recordMoney(tx, {
      orgId: ctx.orgId,
      amountCents: -p.amountCents,
      currency: inv.currency,
      source: "invoice",
      refType: "invoice_payment",
      refId: p.id,
      customerId: inv.customerId,
      memo: `${inv.number} payment removed`,
      createdBy: ctx.user.id,
    })
    return { p, inv }
  })
  await audit(
    ctx,
    "payment.deleted",
    `Removed a ${formatMoney(done.p.amountCents, done.inv.currency)} payment from ${done.inv.number}`,
    { target: { type: "invoice", id: done.inv.id } },
  )
}

// ---------- Customer view link ----------

/**
 * A sent quote or invoice by its link, for the customer's page. No session needed:
 * the 144-bit token is the credential. Drafts and malformed links return null.
 */
export async function getPublicInvoice(token: string) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) return null
  const [inv] = await db
    .select()
    .from(invoice)
    .where(and(eq(invoice.publicToken, token), ne(invoice.status, "draft")))
  if (!inv || !(await moduleEnabled(inv.orgId, "invoicing"))) return null
  const [lines, [cust], [org], settings] = await Promise.all([
    db
      .select()
      .from(invoiceLine)
      .where(eq(invoiceLine.invoiceId, inv.id))
      .orderBy(asc(invoiceLine.position)),
    db
      .select({ name: customer.name, email: customer.email })
      .from(customer)
      .where(and(eq(customer.id, inv.customerId), eq(customer.orgId, inv.orgId))),
    db.select({ name: organization.name }).from(organization).where(eq(organization.id, inv.orgId)),
    getSettings({ orgId: inv.orgId }),
  ])
  return {
    invoice: inv,
    lines,
    customer: cust ? { ...cust, address: inv.billingAddress } : null,
    orgName: org?.name ?? "",
    settings,
  }
}

/** Unpaid invoices past their due date, oldest first: for a reminder job or a dashboard. */
export async function overdueInvoices(ctx: Pick<InvoicingContext, "orgId">, todayStr = today()) {
  return db
    .select({
      id: invoice.id,
      number: invoice.number,
      dueOn: invoice.dueOn,
      currency: invoice.currency,
      balanceCents: sql<number>`(${invoice.totalCents} - ${invoice.amountPaidCents})`.mapWith(
        Number,
      ),
      customerName: customer.name,
    })
    .from(invoice)
    .innerJoin(customer, eq(customer.id, invoice.customerId))
    .where(
      and(
        eq(invoice.orgId, ctx.orgId),
        eq(invoice.kind, "invoice"),
        eq(invoice.status, "sent"),
        gt(invoice.totalCents, invoice.amountPaidCents),
        lt(invoice.dueOn, todayStr),
      ),
    )
    .orderBy(asc(invoice.dueOn))
    .limit(500)
}

/**
 * Raises a chase task for every overdue invoice that doesn't have one open,
 * for whoever handles collections. Safe to run as often as you like.
 */
export async function chaseOverdueInvoices(orgId: string, todayStr = today()) {
  const { modules } = await getFeatures(orgId)
  if (!integrationEnabled(modules, "invoicing.collections")) return 0
  const overdue = await db
    .select({
      id: invoice.id,
      number: invoice.number,
      totalCents: invoice.totalCents,
      amountPaidCents: invoice.amountPaidCents,
      currency: invoice.currency,
      dueOn: invoice.dueOn,
      customerName: customer.name,
    })
    .from(invoice)
    .innerJoin(customer, eq(customer.id, invoice.customerId))
    .where(
      and(
        eq(invoice.orgId, orgId),
        eq(invoice.kind, "invoice"),
        eq(invoice.status, "sent"),
        lt(invoice.dueOn, todayStr),
        sql`${invoice.amountPaidCents} < ${invoice.totalCents}`,
      ),
    )
  let raised = 0
  for (const inv of overdue) {
    const t = await raiseTask({
      orgId,
      title: `Chase ${inv.number}: ${inv.customerName} owes ${formatMoney(inv.totalCents - inv.amountPaidCents, inv.currency)}`,
      duty: "collections",
      dueOn: todayStr,
      source: { type: "invoice", id: inv.id },
      description: `Due ${inv.dueOn}. This task closes by itself when the invoice is paid in full.`,
    })
    if (t) {
      raised++
      await announceTask(orgId, t)
    }
  }
  return raised
}
