import { sql } from "drizzle-orm"
import {
  bigint,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { customer } from "./crm"
import { product } from "./inventory"
import { purchaseOrder, purchaseOrderLine, purchaseReturn } from "./purchasing"

const orgId = () =>
  uuid("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" })

/** Per-org numbering for bills, payments and credits. Row-locked counters. */
export const payableSettings = pgTable("payable_settings", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  billPrefix: text("bill_prefix").notNull().default("BL-"),
  billNext: integer("bill_next").notNull().default(1),
  paymentPrefix: text("payment_prefix").notNull().default("PAY-"),
  paymentNext: integer("payment_next").notNull().default(1),
  creditPrefix: text("credit_prefix").notNull().default("CR-"),
  creditNext: integer("credit_next").notNull().default(1),
})

export const BILL_STATUSES = [
  "draft",
  "on_hold",
  "pending_approval",
  "approved",
  "partially_paid",
  "paid",
  "void",
] as const

/**
 * A supplier's invoice: what you owe. Checked against the purchase order
 * and what arrived (the match), approved, then paid.
 */
export const supplierBill = pgTable(
  "supplier_bill",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    /** The supplier's own invoice number. The same one twice is refused. */
    supplierRef: text("supplier_ref").notNull(),
    purchaseOrderId: uuid("purchase_order_id"),
    status: text("status", { enum: BILL_STATUSES }).notNull().default("draft"),
    billDate: date("bill_date").notNull(),
    dueDate: date("due_date").notNull(),
    currency: text("currency").notNull(),
    subtotalCents: bigint("subtotal_cents", { mode: "number" }).notNull().default(0),
    taxCents: bigint("tax_cents", { mode: "number" }).notNull().default(0),
    totalCents: bigint("total_cents", { mode: "number" }).notNull().default(0),
    paidCents: bigint("paid_cents", { mode: "number" }).notNull().default(0),
    creditedCents: bigint("credited_cents", { mode: "number" }).notNull().default(0),
    /** What didn't match the order or the deliveries when it was last checked. */
    matchIssues: jsonb("match_issues").$type<string[]>().notNull().default([]),
    /** Someone accepted the differences and let it go on to approval. */
    holdReleasedBy: uuid("hold_released_by").references(() => user.id, { onDelete: "set null" }),
    holdReleasedAt: timestamp("hold_released_at", { withTimezone: true }),
    holdNote: text("hold_note"),
    notes: text("notes"),
    voidReason: text("void_reason"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    uniqueIndex("supplier_bill_number_uq").on(t.orgId, t.number),
    // Duplicate invoices: one live bill per supplier invoice number.
    uniqueIndex("supplier_bill_ref_uq")
      .on(t.orgId, t.supplierId, sql`lower(${t.supplierRef})`)
      .where(sql`${t.status} <> 'void'`),
    index("supplier_bill_org_idx").on(t.orgId, t.status, t.dueDate),
    index("supplier_bill_po_idx").on(t.purchaseOrderId),
    unique("supplier_bill_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "supplier_bill_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "supplier_bill_po_fk",
      columns: [t.purchaseOrderId, t.orgId],
      foreignColumns: [purchaseOrder.id, purchaseOrder.orgId],
    }).onDelete("no action"),
  ],
)

export const supplierBillLine = pgTable(
  "supplier_bill_line",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    billId: uuid("bill_id").notNull(),
    position: integer("position").notNull(),
    /** The order line this bills for, when the bill is against an order. */
    purchaseOrderLineId: uuid("purchase_order_line_id"),
    productId: uuid("product_id"),
    description: text("description").notNull(),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
    lineTotalCents: bigint("line_total_cents", { mode: "number" }).notNull(),
  },
  (t) => [
    index("supplier_bill_line_bill_idx").on(t.billId, t.position),
    index("supplier_bill_line_po_line_idx").on(t.purchaseOrderLineId),
    foreignKey({
      name: "supplier_bill_line_bill_fk",
      columns: [t.billId, t.orgId],
      foreignColumns: [supplierBill.id, supplierBill.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_bill_line_po_line_fk",
      columns: [t.purchaseOrderLineId, t.orgId],
      foreignColumns: [purchaseOrderLine.id, purchaseOrderLine.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "supplier_bill_line_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
  ],
)

export const SUPPLIER_PAYMENT_METHODS = ["bank_transfer", "cash", "check", "card", "other"] as const

/** Money paid to a supplier against a bill. Posted to the money ledger as money out. */
export const supplierPayment = pgTable(
  "supplier_payment",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    billId: uuid("bill_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    paidOn: date("paid_on").notNull(),
    method: text("method", { enum: SUPPLIER_PAYMENT_METHODS }).notNull(),
    reference: text("reference"),
    /** Same key twice (a double click, a retry) records one payment. */
    idempotencyKey: text("idempotency_key"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("supplier_payment_number_uq").on(t.orgId, t.number),
    uniqueIndex("supplier_payment_idem_uq")
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("supplier_payment_bill_idx").on(t.billId),
    index("supplier_payment_org_idx").on(t.orgId, t.paidOn.desc()),
    foreignKey({
      name: "supplier_payment_bill_fk",
      columns: [t.billId, t.orgId],
      foreignColumns: [supplierBill.id, supplierBill.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_payment_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
  ],
)

/**
 * Money a supplier owes back (usually for returned goods), used to reduce
 * what you pay on their bills. Append-only.
 */
export const supplierCredit = pgTable(
  "supplier_credit",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    /** The return it's for. One credit per return. */
    returnId: uuid("return_id"),
    supplierRef: text("supplier_ref"),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    reason: text("reason").notNull(),
    creditedOn: date("credited_on").notNull(),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("supplier_credit_number_uq").on(t.orgId, t.number),
    uniqueIndex("supplier_credit_return_uq").on(t.returnId).where(sql`${t.returnId} is not null`),
    index("supplier_credit_supplier_idx").on(t.orgId, t.supplierId),
    unique("supplier_credit_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "supplier_credit_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "supplier_credit_return_fk",
      columns: [t.returnId, t.orgId],
      foreignColumns: [purchaseReturn.id, purchaseReturn.orgId],
    }).onDelete("no action"),
  ],
)

/** How much of a credit went against which bill. Append-only. */
export const supplierCreditApplication = pgTable(
  "supplier_credit_application",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    creditId: uuid("credit_id").notNull(),
    billId: uuid("bill_id").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("supplier_credit_application_credit_idx").on(t.creditId),
    index("supplier_credit_application_bill_idx").on(t.billId),
    foreignKey({
      name: "supplier_credit_application_credit_fk",
      columns: [t.creditId, t.orgId],
      foreignColumns: [supplierCredit.id, supplierCredit.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_credit_application_bill_fk",
      columns: [t.billId, t.orgId],
      foreignColumns: [supplierBill.id, supplierBill.orgId],
    }).onDelete("cascade"),
  ],
)

export type SupplierBill = typeof supplierBill.$inferSelect
export type SupplierBillLine = typeof supplierBillLine.$inferSelect
export type SupplierPayment = typeof supplierPayment.$inferSelect
export type SupplierCredit = typeof supplierCredit.$inferSelect
export type BillStatus = (typeof BILL_STATUSES)[number]
