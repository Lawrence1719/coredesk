import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth"
import { customer } from "./crm"
import { hrDepartment } from "./hr"
import { location, product } from "./inventory"

const orgId = () =>
  uuid("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" })

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}

/** Per-org numbering for requests, orders, receipts and returns. Row-locked counters. */
export const purchaseSettings = pgTable("purchase_settings", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  requestPrefix: text("request_prefix").notNull().default("PR-"),
  requestNext: integer("request_next").notNull().default(1),
  orderPrefix: text("order_prefix").notNull().default("PO-"),
  orderNext: integer("order_next").notNull().default(1),
  receiptPrefix: text("receipt_prefix").notNull().default("GR-"),
  receiptNext: integer("receipt_next").notNull().default(1),
  returnPrefix: text("return_prefix").notNull().default("RT-"),
  returnNext: integer("return_next").notNull().default(1),
})

// ---------- Suppliers ----------

/**
 * Buying details for a contact marked as a supplier (customer.is_supplier).
 * One contacts list serves both sides, so a business that buys from and
 * sells to the same company has one record.
 */
export const supplierProfile = pgTable(
  "supplier_profile",
  {
    supplierId: uuid("supplier_id").primaryKey(),
    orgId: orgId(),
    /** Days after the bill until payment is due. */
    paymentTermsDays: integer("payment_terms_days").notNull().default(30),
    /** Usual days from order to delivery. */
    leadTimeDays: integer("lead_time_days").notNull().default(7),
    currency: text("currency").notNull().default("USD"),
    taxId: text("tax_id"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("supplier_profile_org_idx").on(t.orgId),
    foreignKey({
      name: "supplier_profile_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("cascade"),
  ],
)

/** What a supplier charges for a product: the price list used when no quote is needed. */
export const supplierPrice = pgTable(
  "supplier_price",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    supplierId: uuid("supplier_id").notNull(),
    productId: uuid("product_id").notNull(),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    /** Smallest order they accept, in thousandths. */
    minQtyMilli: bigint("min_qty_milli", { mode: "number" }).notNull().default(0),
    leadTimeDays: integer("lead_time_days"),
    supplierSku: text("supplier_sku"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("supplier_price_uq").on(t.supplierId, t.productId),
    index("supplier_price_product_idx").on(t.orgId, t.productId),
    foreignKey({
      name: "supplier_price_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_price_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("cascade"),
  ],
)

// ---------- Purchase requests ----------

export const REQUISITION_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "ordered",
  "cancelled",
] as const
export const REQUISITION_SOURCES = ["manual", "low_stock"] as const

/**
 * Someone needs something bought. Goes through approvals, then (optionally)
 * supplier quotes, then becomes one or more purchase orders.
 */
export const purchaseRequisition = pgTable(
  "purchase_requisition",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    status: text("status", { enum: REQUISITION_STATUSES }).notNull().default("draft"),
    /** "low_stock": raised by the system for products at their reorder point. */
    source: text("source", { enum: REQUISITION_SOURCES }).notNull().default("manual"),
    title: text("title").notNull(),
    reason: text("reason"),
    departmentId: uuid("department_id"),
    neededBy: date("needed_by"),
    currency: text("currency").notNull(),
    estimatedTotalCents: bigint("estimated_total_cents", { mode: "number" }).notNull().default(0),
    requestedBy: uuid("requested_by").references(() => user.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("purchase_requisition_number_uq").on(t.orgId, t.number),
    index("purchase_requisition_org_idx").on(t.orgId, t.status, t.createdAt.desc()),
    // One open automatic draft per org: low-stock lines collect on it.
    uniqueIndex("purchase_requisition_auto_draft_uq")
      .on(t.orgId)
      .where(sql`${t.source} = 'low_stock' and ${t.status} = 'draft'`),
    unique("purchase_requisition_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "purchase_requisition_department_fk",
      columns: [t.departmentId, t.orgId],
      foreignColumns: [hrDepartment.id, hrDepartment.orgId],
    }).onDelete("no action"),
  ],
)

export const purchaseRequisitionLine = pgTable(
  "purchase_requisition_line",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    requisitionId: uuid("requisition_id").notNull(),
    position: integer("position").notNull(),
    /** A stocked product, or null for a one-off item described in words. */
    productId: uuid("product_id"),
    description: text("description").notNull(),
    unit: text("unit").notNull().default("pcs"),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    estUnitCostCents: bigint("est_unit_cost_cents", { mode: "number" }).notNull().default(0),
    /** Who to buy it from when no quote decides it. */
    supplierId: uuid("supplier_id"),
  },
  (t) => [
    index("purchase_requisition_line_req_idx").on(t.requisitionId, t.position),
    uniqueIndex("purchase_requisition_line_product_uq")
      .on(t.requisitionId, t.productId)
      .where(sql`${t.productId} is not null`),
    unique("purchase_requisition_line_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "purchase_requisition_line_req_fk",
      columns: [t.requisitionId, t.orgId],
      foreignColumns: [purchaseRequisition.id, purchaseRequisition.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_requisition_line_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "purchase_requisition_line_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
  ],
)

// ---------- Supplier quotes ----------

export const QUOTE_STATUSES = ["received", "chosen", "declined"] as const

/** A supplier's price for a request. When the business asks for quotes, one is chosen. */
export const supplierQuote = pgTable(
  "supplier_quote",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    requisitionId: uuid("requisition_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    status: text("status", { enum: QUOTE_STATUSES }).notNull().default("received"),
    reference: text("reference"),
    validUntil: date("valid_until"),
    leadTimeDays: integer("lead_time_days"),
    currency: text("currency").notNull(),
    totalCents: bigint("total_cents", { mode: "number" }).notNull(),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("supplier_quote_supplier_uq").on(t.requisitionId, t.supplierId),
    uniqueIndex("supplier_quote_chosen_uq").on(t.requisitionId).where(sql`${t.status} = 'chosen'`),
    unique("supplier_quote_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "supplier_quote_req_fk",
      columns: [t.requisitionId, t.orgId],
      foreignColumns: [purchaseRequisition.id, purchaseRequisition.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_quote_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
  ],
)

export const supplierQuoteLine = pgTable(
  "supplier_quote_line",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    quoteId: uuid("quote_id").notNull(),
    requisitionLineId: uuid("requisition_line_id").notNull(),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("supplier_quote_line_uq").on(t.quoteId, t.requisitionLineId),
    foreignKey({
      name: "supplier_quote_line_quote_fk",
      columns: [t.quoteId, t.orgId],
      foreignColumns: [supplierQuote.id, supplierQuote.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_quote_line_req_line_fk",
      columns: [t.requisitionLineId, t.orgId],
      foreignColumns: [purchaseRequisitionLine.id, purchaseRequisitionLine.orgId],
    }).onDelete("cascade"),
  ],
)

// ---------- Purchase orders ----------

export const PURCHASE_ORDER_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "sent",
  "partially_received",
  "received",
  "closed",
  "cancelled",
] as const

export const purchaseOrder = pgTable(
  "purchase_order",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    status: text("status", { enum: PURCHASE_ORDER_STATUSES }).notNull().default("draft"),
    supplierId: uuid("supplier_id").notNull(),
    requisitionId: uuid("requisition_id"),
    quoteId: uuid("quote_id"),
    /** Where the goods are received into stock. */
    locationId: uuid("location_id"),
    orderDate: date("order_date").notNull(),
    expectedOn: date("expected_on"),
    currency: text("currency").notNull(),
    subtotalCents: bigint("subtotal_cents", { mode: "number" }).notNull().default(0),
    taxCents: bigint("tax_cents", { mode: "number" }).notNull().default(0),
    totalCents: bigint("total_cents", { mode: "number" }).notNull().default(0),
    /** Copied from the supplier when the order is made. */
    paymentTermsDays: integer("payment_terms_days").notNull().default(30),
    notes: text("notes"),
    cancelReason: text("cancel_reason"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("purchase_order_number_uq").on(t.orgId, t.number),
    index("purchase_order_org_idx").on(t.orgId, t.status, t.createdAt.desc()),
    index("purchase_order_supplier_idx").on(t.orgId, t.supplierId),
    unique("purchase_order_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "purchase_order_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "purchase_order_req_fk",
      columns: [t.requisitionId, t.orgId],
      foreignColumns: [purchaseRequisition.id, purchaseRequisition.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "purchase_order_quote_fk",
      columns: [t.quoteId, t.orgId],
      foreignColumns: [supplierQuote.id, supplierQuote.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "purchase_order_location_fk",
      columns: [t.locationId, t.orgId],
      foreignColumns: [location.id, location.orgId],
    }).onDelete("no action"),
  ],
)

export const purchaseOrderLine = pgTable(
  "purchase_order_line",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    position: integer("position").notNull(),
    productId: uuid("product_id"),
    description: text("description").notNull(),
    unit: text("unit").notNull().default("pcs"),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
    lineTotalCents: bigint("line_total_cents", { mode: "number" }).notNull(),
    /** Good goods taken in. The order is complete when this reaches the quantity. */
    acceptedMilli: bigint("accepted_milli", { mode: "number" }).notNull().default(0),
    /** Turned away at receiving (quality check). Not stocked. */
    rejectedMilli: bigint("rejected_milli", { mode: "number" }).notNull().default(0),
    /** Sent back: rejected goods, and stocked goods returned later. */
    returnedRejectedMilli: bigint("returned_rejected_milli", { mode: "number" })
      .notNull()
      .default(0),
    returnedStockMilli: bigint("returned_stock_milli", { mode: "number" }).notNull().default(0),
    /** The request line this fills. Cleared if the order is cancelled. */
    requisitionLineId: uuid("requisition_line_id"),
  },
  (t) => [
    index("purchase_order_line_po_idx").on(t.purchaseOrderId, t.position),
    // A request line is ordered at most once (while its order is live).
    uniqueIndex("purchase_order_line_req_line_uq")
      .on(t.requisitionLineId)
      .where(sql`${t.requisitionLineId} is not null`),
    unique("purchase_order_line_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "purchase_order_line_po_fk",
      columns: [t.purchaseOrderId, t.orgId],
      foreignColumns: [purchaseOrder.id, purchaseOrder.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_order_line_product_fk",
      columns: [t.productId, t.orgId],
      foreignColumns: [product.id, product.orgId],
    }).onDelete("no action"),
    foreignKey({
      name: "purchase_order_line_req_line_fk",
      columns: [t.requisitionLineId, t.orgId],
      foreignColumns: [purchaseRequisitionLine.id, purchaseRequisitionLine.orgId],
    }).onDelete("no action"),
  ],
)

// ---------- Receiving ----------

/** Goods arriving against a purchase order. Append-only. */
export const goodsReceipt = pgTable(
  "goods_receipt",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    locationId: uuid("location_id").notNull(),
    receivedOn: date("received_on").notNull(),
    /** The supplier's delivery note number. */
    deliveryNote: text("delivery_note"),
    note: text("note"),
    /** Same key twice (a double click, a retry) records one receipt. */
    idempotencyKey: text("idempotency_key"),
    receivedBy: uuid("received_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("goods_receipt_number_uq").on(t.orgId, t.number),
    uniqueIndex("goods_receipt_idem_uq")
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("goods_receipt_po_idx").on(t.purchaseOrderId),
    unique("goods_receipt_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "goods_receipt_po_fk",
      columns: [t.purchaseOrderId, t.orgId],
      foreignColumns: [purchaseOrder.id, purchaseOrder.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "goods_receipt_location_fk",
      columns: [t.locationId, t.orgId],
      foreignColumns: [location.id, location.orgId],
    }).onDelete("no action"),
  ],
)

export const goodsReceiptLine = pgTable(
  "goods_receipt_line",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    receiptId: uuid("receipt_id").notNull(),
    purchaseOrderLineId: uuid("purchase_order_line_id").notNull(),
    productId: uuid("product_id"),
    acceptedMilli: bigint("accepted_milli", { mode: "number" }).notNull(),
    rejectedMilli: bigint("rejected_milli", { mode: "number" }).notNull().default(0),
    rejectReason: text("reject_reason"),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
  },
  (t) => [
    index("goods_receipt_line_receipt_idx").on(t.receiptId),
    index("goods_receipt_line_po_line_idx").on(t.purchaseOrderLineId),
    foreignKey({
      name: "goods_receipt_line_receipt_fk",
      columns: [t.receiptId, t.orgId],
      foreignColumns: [goodsReceipt.id, goodsReceipt.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "goods_receipt_line_po_line_fk",
      columns: [t.purchaseOrderLineId, t.orgId],
      foreignColumns: [purchaseOrderLine.id, purchaseOrderLine.orgId],
    }).onDelete("cascade"),
  ],
)

// ---------- Returns to suppliers ----------

export const PURCHASE_RETURN_STATUSES = ["sent", "credited"] as const

/** Goods sent back to a supplier. Stocked goods leave inventory when it's made. Append-only lines. */
export const purchaseReturn = pgTable(
  "purchase_return",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    number: text("number").notNull(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    locationId: uuid("location_id"),
    status: text("status", { enum: PURCHASE_RETURN_STATUSES }).notNull().default("sent"),
    reason: text("reason").notNull(),
    currency: text("currency").notNull(),
    totalCents: bigint("total_cents", { mode: "number" }).notNull(),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("purchase_return_number_uq").on(t.orgId, t.number),
    index("purchase_return_po_idx").on(t.purchaseOrderId),
    unique("purchase_return_id_org_uq").on(t.id, t.orgId),
    foreignKey({
      name: "purchase_return_po_fk",
      columns: [t.purchaseOrderId, t.orgId],
      foreignColumns: [purchaseOrder.id, purchaseOrder.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_return_supplier_fk",
      columns: [t.supplierId, t.orgId],
      foreignColumns: [customer.id, customer.orgId],
    }).onDelete("no action"),
  ],
)

export const purchaseReturnLine = pgTable(
  "purchase_return_line",
  {
    id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
    orgId: orgId(),
    returnId: uuid("return_id").notNull(),
    purchaseOrderLineId: uuid("purchase_order_line_id").notNull(),
    productId: uuid("product_id"),
    quantityMilli: bigint("quantity_milli", { mode: "number" }).notNull(),
    /** True: taken out of stock. False: rejected at receiving, never stocked. */
    fromStock: boolean("from_stock").notNull(),
    unitCostCents: bigint("unit_cost_cents", { mode: "number" }).notNull(),
  },
  (t) => [
    index("purchase_return_line_return_idx").on(t.returnId),
    foreignKey({
      name: "purchase_return_line_return_fk",
      columns: [t.returnId, t.orgId],
      foreignColumns: [purchaseReturn.id, purchaseReturn.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_return_line_po_line_fk",
      columns: [t.purchaseOrderLineId, t.orgId],
      foreignColumns: [purchaseOrderLine.id, purchaseOrderLine.orgId],
    }).onDelete("cascade"),
  ],
)

export type PurchaseRequisition = typeof purchaseRequisition.$inferSelect
export type PurchaseRequisitionLine = typeof purchaseRequisitionLine.$inferSelect
export type SupplierQuote = typeof supplierQuote.$inferSelect
export type PurchaseOrder = typeof purchaseOrder.$inferSelect
export type PurchaseOrderLine = typeof purchaseOrderLine.$inferSelect
export type GoodsReceipt = typeof goodsReceipt.$inferSelect
export type PurchaseReturn = typeof purchaseReturn.$inferSelect
export type SupplierProfile = typeof supplierProfile.$inferSelect
export type SupplierPrice = typeof supplierPrice.$inferSelect
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number]
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number]
