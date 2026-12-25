import {
  formatMoney,
  formatPercent,
  formatQuantity,
  formatStockQuantity,
  today,
} from "@templates/core"
import { documentDetails, type Features } from "@templates/features/definitions"
import type { PayrollWeek } from "@templates/hr"
import {
  formatDays,
  formatHours,
  frequencyLabels,
  PAY_LABELS,
  payLabels,
  signedPayItem,
} from "@templates/hr/definitions"
import type { getPublicInvoice } from "@templates/invoicing"
import { invoiceState, STATE_LABELS } from "@templates/invoicing/definitions"
import type { getOrder } from "@templates/orders"
import { STATUS_LABELS } from "@templates/orders/definitions"
import type { getSale, shiftReport } from "@templates/pos"
import {
  CASH_MOVEMENT_LABELS,
  SALE_STATE_LABELS,
  saleState,
  TENDER_LABELS,
} from "@templates/pos/definitions"
import type { getOrder as getPurchaseOrder } from "@templates/purchasing"
import { ORDER_STATUS_LABELS } from "@templates/purchasing/definitions"

type Brand = Features["documents"]
type Pair = [string, string]
type Total = [string, string, boolean?]

/** Only these display fields cross the client boundary. No ORM objects or public tokens. */
export type BusinessDocument = {
  brand: Brand
  title: string
  number: string
  status: string
  notice?: string
  receipt?: boolean
  party?: { label: string; name: string; details: string }
  facts: Pair[]
  columns: string[]
  rows: string[][]
  totals: Total[]
  notes: Pair[]
}

const dayFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
export const formatDay = (day: string) => dayFmt.format(new Date(day + "T00:00:00Z"))
const stamp = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date)
const join = (...values: (string | null | undefined)[]) => values.filter(Boolean).join("\n")
const optional = (label: string, value?: string | null): Pair[] => (value ? [[label, value]] : [])
function totals(d: {
  subtotalCents: number
  taxCents: number
  totalCents: number
  currency: string
}): Total[] {
  const result: Total[] = [["Subtotal", formatMoney(d.subtotalCents, d.currency)]]
  if (d.taxCents) result.push(["Tax", formatMoney(d.taxCents, d.currency)])
  result.push(["Total", formatMoney(d.totalCents, d.currency), true])
  return result
}
function items(
  lines: {
    description: string
    quantityMilli: number
    unitPriceCents: number
    taxRateBp: number
    amountCents: number
    sku?: string | null
    unit?: string | null
  }[],
  currency: string,
) {
  const tax = lines.some((l) => l.taxRateBp !== 0)
  return {
    columns: ["Description", "Qty", "Unit price", ...(tax ? ["Tax"] : []), "Amount"],
    rows: lines.map((l) => [
      join(l.description, l.sku),
      formatStockQuantity(l.quantityMilli, l.unit ?? undefined),
      formatMoney(l.unitPriceCents, currency),
      ...(tax ? [l.taxRateBp ? formatPercent(l.taxRateBp) : "—"] : []),
      formatMoney(l.amountCents, currency),
    ]),
  }
}

type InvoiceData = NonNullable<Awaited<ReturnType<typeof getPublicInvoice>>>
export function invoiceDocument(
  { invoice: d, lines, customer, orgName, settings }: InvoiceData,
  brand: Brand,
): BusinessDocument {
  const quote = d.kind === "quote",
    state = invoiceState(d, today())
  const amounts = totals(d)
  if (!quote && d.amountPaidCents > 0) {
    amounts.push(["Paid", "−" + formatMoney(d.amountPaidCents, d.currency)])
    if (state !== "void")
      amounts.push(["Balance due", formatMoney(d.totalCents - d.amountPaidCents, d.currency), true])
  }
  return {
    brand: {
      ...brand,
      name: brand.name || settings.businessName || orgName,
      details:
        d.status === "draft"
          ? documentDetails(brand, settings.businessDetails)
          : (d.issuerDetails ?? ""),
      addressBook: undefined,
      footer: join(settings.footer, brand.footer),
    },
    title: quote ? "Quote" : "Invoice",
    number: d.number ?? "Draft",
    status: STATE_LABELS[state],
    notice:
      state === "void"
        ? "Void — this document is no longer valid."
        : state === "draft"
          ? "Draft — not finalized."
          : undefined,
    party: {
      label: quote ? "Prepared for" : "Bill to",
      name: customer?.name ?? "—",
      details: join(customer?.address, customer?.email),
    },
    facts: [
      ["Issued", formatDay(d.issueDate)],
      ...optional(quote ? "Valid until" : "Due", d.dueOn && formatDay(d.dueOn)),
      ["Currency", d.currency],
    ],
    ...items(lines, d.currency),
    totals: amounts,
    notes: [
      ...optional("Notes", d.notes),
      ...optional(
        "How to pay",
        !quote && ["open", "partial", "overdue"].includes(state)
          ? settings.paymentInstructions
          : null,
      ),
      ...optional("Terms", d.terms),
    ],
  }
}

export function purchaseDocument(
  po: NonNullable<Awaited<ReturnType<typeof getPurchaseOrder>>>,
  brand: Brand,
): BusinessDocument {
  return {
    brand: { ...brand, details: documentDetails(brand), addressBook: undefined },
    title: "Purchase order",
    number: po.number,
    status: ORDER_STATUS_LABELS[po.status],
    notice:
      po.status === "draft" || po.status === "pending_approval"
        ? "Not approved — do not fulfill."
        : po.status === "cancelled"
          ? "Cancelled — do not fulfill."
          : undefined,
    party: {
      label: "Supplier",
      name: po.supplierName,
      details: join(po.supplierAddress, po.supplierEmail),
    },
    facts: [
      ["Ordered", formatDay(po.orderDate)],
      ...optional("Expected", po.expectedOn && formatDay(po.expectedOn)),
      ["Payment terms", po.paymentTermsDays + " days"],
      ["Currency", po.currency],
    ],
    columns: ["Description", "Qty", "Unit cost", "Amount"],
    rows: po.lines.map((l) => [
      join(l.description, l.sku),
      formatStockQuantity(l.quantityMilli, l.unit),
      formatMoney(l.unitCostCents, po.currency),
      formatMoney(l.lineTotalCents, po.currency),
    ]),
    totals: totals(po),
    notes: [...optional("Deliver to", po.locationName), ...optional("Notes", po.notes)],
  }
}

export function salesDocument(
  { order: o, customer, lines }: Awaited<ReturnType<typeof getOrder>>,
  brand: Brand,
): BusinessDocument {
  return {
    brand: { ...brand, details: documentDetails(brand), addressBook: undefined },
    title: "Sales order",
    number: o.number,
    status: STATUS_LABELS[o.status],
    notice:
      o.status === "draft"
        ? "Draft — not confirmed."
        : o.status === "cancelled"
          ? "Cancelled — do not fulfill."
          : undefined,
    party: {
      label: "Customer",
      name: customer?.name ?? "—",
      details: join(customer?.address, customer?.email),
    },
    facts: [
      ["Ordered", formatDay(o.orderDate)],
      ...optional("Requested", o.requestedOn && formatDay(o.requestedOn)),
      ["Currency", o.currency],
    ],
    ...items(lines, o.currency),
    totals: totals(o),
    notes: [...optional("Ship to", o.shippingAddress), ...optional("Notes", o.notes)],
  }
}

export function receiptDocument(
  data: Awaited<ReturnType<typeof getSale>>,
  brand: Brand,
): BusinessDocument {
  const { sale: s, settings, lines, payments, refunds } = data
  const money = (n: number) => formatMoney(n, s.currency)
  const change = payments.reduce((n, p) => n + p.changeCents, 0)
  const amounts: Total[] = [["Subtotal", money(s.subtotalCents)]]
  if (s.discountCents) amounts.push(["Discounts", "−" + money(s.discountCents)])
  if (s.taxCents)
    amounts.push([
      "Tax " +
        formatPercent(lines[0]?.taxRateBp ?? 0) +
        (settings.pricesIncludeTax ? " incl." : ""),
      money(s.taxCents),
    ])
  amounts.push(["Total", money(s.totalCents), true])
  for (const p of payments)
    amounts.push([join(TENDER_LABELS[p.tender], p.reference), money(p.tenderedCents)])
  if (change) amounts.push(["Change", money(change)])
  for (const r of refunds)
    amounts.push(["Refunded (" + TENDER_LABELS[r.tender] + ")", "−" + money(r.amountCents)])
  if (s.refundedCents) amounts.push(["Net paid", money(s.totalCents - s.refundedCents), true])
  return {
    brand: {
      ...brand,
      name: brand.name || data.orgName,
      details: join(documentDetails(brand), settings.receiptHeader),
      addressBook: undefined,
      footer: join(settings.receiptFooter, brand.footer),
    },
    receipt: true,
    title: "Receipt",
    number: s.number,
    status: SALE_STATE_LABELS[saleState({ ...s, refundedAll: data.refundedAll })],
    facts: [
      ["Date", stamp(s.createdAt, settings.timeZone)],
      ...optional("Register", data.register?.name),
      ...optional("Cashier", data.cashierName),
      ...optional("Customer", data.customer?.name),
    ],
    columns: ["Item", "Amount"],
    rows: lines.map((l) => [
      join(
        l.description,
        l.sku,
        formatQuantity(l.quantityMilli) +
          " × " +
          money(l.unitPriceCents) +
          (l.discountBp ? " · " + formatPercent(l.discountBp) + " off" : ""),
      ),
      money(l.totalCents),
    ]),
    totals: amounts,
    notes: [],
  }
}

export function shiftDocument(
  r: Awaited<ReturnType<typeof shiftReport>>,
  brand: Brand,
  timeZone: string,
): BusinessDocument {
  const { shift: s, totals: t, drawer: d } = r,
    money = (n: number) => formatMoney(n === 0 ? 0 : n, r.currency)
  const amounts: Total[] = [
    ["Before discounts", money(t.subtotalCents)],
    ["Discounts", money(-t.discountCents)],
    [r.pricesIncludeTax ? "Tax (included)" : "Tax", money(t.taxCents)],
    ["Total sold", money(t.totalCents), true],
    ["Refunds", money(-t.refundsCents)],
    ["Net", money(t.totalCents - t.refundsCents), true],
    ["Opening float", money(d.openingFloatCents)],
    ["Cash sales", money(d.cashSalesCents)],
    ["Cash in", money(d.paidInCents)],
    ["Cash out", money(-d.paidOutCents)],
    ["Cash refunds", money(-d.cashRefundsCents)],
    ["Expected cash", money(d.expectedCents), true],
  ]
  if (s.countedCashCents !== null)
    amounts.push(
      ["Counted cash", money(s.countedCashCents)],
      [
        "Variance",
        money(s.varianceCents ?? s.countedCashCents - (s.expectedCashCents ?? d.expectedCents)),
        true,
      ],
    )
  return {
    brand: { ...brand, details: documentDetails(brand), addressBook: undefined },
    title: "Shift report",
    number: r.register?.name ?? "Register",
    status: s.status === "open" ? "Open" : "Closed",
    facts: [
      ...optional("Location", r.register?.locationName),
      ["Opened", stamp(s.openedAt, timeZone)],
      ...optional("Opened by", r.openedByName),
      ...optional("Closed", s.closedAt && stamp(s.closedAt, timeZone)),
      ...optional("Closed by", r.closedByName),
      ["Sales", String(t.sales)],
      ["Currency", r.currency],
    ],
    columns: ["Tender", "Sales", "Refunded"],
    rows: r.tenders.map((x) => [
      TENDER_LABELS[x.tender],
      money(x.salesCents),
      money(x.refundsCents),
    ]),
    totals: amounts,
    notes: [
      ...optional(
        "Cash movements",
        r.movements
          .map(
            (m) =>
              CASH_MOVEMENT_LABELS[m.kind] +
              ": " +
              m.reason +
              " · " +
              money(m.amountCents) +
              (m.byName ? " · " + m.byName : ""),
          )
          .join("\n"),
      ),
      ...optional("Closing note", s.closingNote),
    ],
  }
}

export function documentFilename(d: BusinessDocument) {
  const stem = (d.title + "-" + d.number)
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/-$/, "")
    .slice(0, 100)
  return stem + ".pdf"
}

/** Only one employee's locked figures reach the preview and PDF controls. */
export function payslipDocument(
  report: PayrollWeek,
  p: PayrollWeek["people"][number],
  paidAt: Date | null,
  brand: Brand,
): BusinessDocument | null {
  if (!p.currency || p.grossCents === null || !p.payType || !p.rateCents || p.minutes === null)
    return null
  const currency = p.currency
  const net = p.netCents ?? p.grossCents
  return {
    brand,
    title: "Payslip",
    number: report.week + "-" + (p.businessRef ?? p.id.slice(0, 8)),
    status: paidAt ? "Paid" : "Approved · not yet paid",
    party: {
      label: "Employee",
      name: p.name,
      details: formatMoney(p.rateCents, currency) + " " + PAY_LABELS[p.payType],
    },
    facts: [
      ["Pay period", formatDay(report.week) + " – " + formatDay(report.end)],
      ["Frequency", frequencyLabels[report.frequency ?? "weekly"]],
      ["Currency", currency],
      ...optional("Recorded paid", paidAt ? stamp(paidAt, report.timeZone) : undefined),
    ],
    columns: ["Description", "Type", "Amount"],
    rows: [
      [
        "Base pay including applicable overtime and leave",
        "Earnings",
        formatMoney(p.baseCents ?? p.grossCents, currency),
      ],
      ...(p.items ?? []).map((item) => [
        item.label,
        payLabels[item.kind],
        formatMoney(signedPayItem(item), currency),
      ]),
    ],
    totals: [
      ["Gross pay", formatMoney(p.grossCents, currency)],
      ["Total deductions", formatMoney(p.grossCents - net, currency)],
      ["Net pay", formatMoney(net, currency), true],
    ],
    notes: [
      [
        "Attendance",
        formatHours(p.minutes) +
          " worked" +
          (p.payType === "hourly"
            ? " · " + formatHours(p.overtimeMinutes ?? 0) + " overtime at " + report.overtime + "×"
            : ""),
      ],
      ["Leave", formatDays(p.paid) + " paid · " + formatDays(p.unpaid) + " unpaid"],
    ],
  }
}
