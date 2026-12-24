/**
 * Fills a demo organization with ~90 days of members and activity so the
 * dashboard has something to show. Safe to re-run: it creates a fresh org each time.
 *
 *   pnpm --filter @templates/starter seed:demo -- owner@example.test
 *
 * The given user (must already exist) becomes the owner of the demo org.
 */
import { existsSync } from "node:fs"

if (existsSync("../../.env")) process.loadEnvFile("../../.env")

const { db } = await import("@templates/db")
const {
  approvalDecision,
  approvalRequest,
  approvalRule,
  approvalRuleStep,
  auditLog,
  booking,
  bookingHours,
  bookingResource,
  bookingService,
  bookingSettings,
  crmActivity,
  customer,
  customerContact,
  deal,
  employee,
  expense,
  goodsReceipt,
  goodsReceiptLine,
  hrDepartment,
  hrHoliday,
  hrSettings,
  invoice,
  invoiceLine,
  invoiceSettings,
  leaveRequest,
  leaveType,
  location,
  member,
  membership,
  membershipCheckIn,
  membershipEvent,
  membershipPeriod,
  membershipPlan,
  membershipSettings,
  orderSettings,
  orgFeatures,
  organization,
  payment,
  posPayment,
  posRefund,
  posRefundLine,
  posRegister,
  posSale,
  posSaleLine,
  posSettings,
  posShift,
  product,
  project,
  purchaseOrder,
  purchaseOrderLine,
  purchaseRequisition,
  purchaseRequisitionLine,
  purchaseSettings,
  salesOrder,
  salesOrderEvent,
  salesOrderLine,
  stockLevel,
  stockMovement,
  supplierPrice,
  supplierProfile,
  task,
  taskChecklistItem,
  taskComment,
  timeEntry,
  user,
  moneyEntry,
  payableSettings,
  supplierBill,
  supplierBillLine,
  supplierPayment,
  bom,
  bomComponent,
  bomOperation,
  productionSettings,
  workOrder,
  workOrderCompletion,
  workOrderMaterial,
  job,
  jobCost,
  jobSettings,
  jobStageLog,
} = await import("@templates/db/schema")
const { and, eq, sql } = await import("drizzle-orm")
const { computeTotals } = await import("@templates/invoicing/definitions")
const {
  zonedToUtc,
  addDays: addDay,
  today: todayIn,
} = await import("@templates/bookings/definitions")
const { computeCart } = await import("@templates/pos/definitions")
const { periodEndFor } = await import("@templates/memberships/definitions")

const ownerEmail = process.argv.slice(2).find((a) => a.includes("@"))
if (!ownerEmail) throw new Error("Usage: seed:demo -- <owner-email>")
const [owner] = await db.select().from(user).where(eq(user.email, ownerEmail))
if (!owner) throw new Error(`No user ${ownerEmail}. Sign up first.`)

const DAY = 86_400_000
const now = Date.now()
const daysAgo = (d: number, jitterHours = 8) =>
  new Date(now - d * DAY - Math.random() * jitterHours * 3_600_000)
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)] as T

const [org] = await db
  .insert(organization)
  .values({
    name: "Northwind Trading",
    slug: `northwind-${now.toString(36)}`,
    createdAt: daysAgo(95),
  })
  .returning()
if (!org) throw new Error("org insert failed")

await db
  .insert(member)
  .values({ organizationId: org.id, userId: owner.id, role: "owner", createdAt: daysAgo(95) })

const first = [
  "Ana",
  "Ben",
  "Carla",
  "Dev",
  "Eli",
  "Faye",
  "Gio",
  "Hana",
  "Ivan",
  "Jules",
  "Kai",
  "Lia",
  "Marco",
  "Nina",
  "Omar",
  "Pia",
  "Quinn",
  "Rosa",
]
const last = [
  "Reyes",
  "Cruz",
  "Santos",
  "Lim",
  "Tan",
  "Garcia",
  "Mendoza",
  "Bautista",
  "Ramos",
  "Torres",
]

// Members join steadily, a little faster recently.
const people: { id: string; name: string; email: string }[] = [
  { id: owner.id, name: owner.name, email: owner.email },
]
for (let i = 0; i < first.length; i++) {
  const name = `${first[i]} ${pick(last)}`
  const joined = Math.round(90 - (i / first.length) ** 0.8 * 88)
  const [u] = await db
    .insert(user)
    .values({
      name,
      email: `${name.toLowerCase().replace(/\W+/g, ".")}.${now.toString(36)}@demo.test`,
      emailVerified: true,
      createdAt: daysAgo(joined),
    })
    .returning()
  if (!u) continue
  await db.insert(member).values({
    organizationId: org.id,
    userId: u.id,
    role: i < 3 ? "admin" : "member",
    createdAt: daysAgo(joined),
  })
  people.push({ id: u.id, name: u.name, email: u.email })
  await db.insert(auditLog).values({
    orgId: org.id,
    actorId: u.id,
    actorName: u.name,
    actorEmail: u.email,
    action: "member.joined",
    summary: `${u.name} joined as ${i < 3 ? "admin" : "member"}`,
    createdAt: daysAgo(joined),
  })
}

// Weekday-heavy activity that grows over the period.
const events = [
  ["customer.created", "Added customer"],
  ["customer.updated", "Updated customer"],
  ["order.created", "Created order"],
  ["order.fulfilled", "Fulfilled order"],
  ["invoice.sent", "Sent invoice"],
  ["stock.adjusted", "Adjusted stock for"],
] as const
const companies = [
  "Bluebay Foods",
  "Kestrel Labs",
  "Harbor & Co",
  "Pinecrest",
  "Sunline Retail",
  "Atlas Hardware",
]
const rows: (typeof auditLog.$inferInsert)[] = []
for (let d = 89; d >= 0; d--) {
  const weekday = new Date(now - d * DAY).getUTCDay()
  const base = 4 + (90 - d) / 9
  const n = Math.round(
    base * (weekday === 0 || weekday === 6 ? 0.3 : 1) * (0.7 + Math.random() * 0.6),
  )
  const active = people.slice(0, Math.max(2, Math.round(people.length * (1 - d / 100))))
  for (let k = 0; k < n; k++) {
    const who = Math.random() < 0.35 ? (people[1] ?? people[0]!) : pick(active)
    const [action, verb] = pick([...events])
    rows.push({
      orgId: org.id,
      actorId: who.id,
      actorName: who.name,
      actorEmail: who.email,
      action,
      summary: `${verb} ${pick(companies)}`,
      createdAt: daysAgo(d, 10),
    })
  }
}
for (let i = 0; i < rows.length; i += 500) await db.insert(auditLog).values(rows.slice(i, i + 500))

// ---------- CRM: customers, contacts, deals and timelines ----------
const reps = people.slice(0, 6)
const accounts = [
  ["Bluebay Foods", "wholesale, food", "active"],
  ["Kestrel Labs", "software", "active"],
  ["Harbor & Co", "retail", "active"],
  ["Pinecrest Clinics", "healthcare, vip", "active"],
  ["Sunline Retail", "retail", "lead"],
  ["Atlas Hardware", "wholesale", "active"],
  ["Mariner Logistics", "logistics", "lead"],
  ["Orchid Hotels", "hospitality, vip", "active"],
  ["Copperleaf Cafe", "food", "lead"],
  ["Granite Builders", "construction", "inactive"],
  ["Lumen Studio", "creative", "lead"],
  ["Northstar Schools", "education", "active"],
] as const
const roles = ["Owner", "Operations Manager", "Purchasing", "Finance Lead", "CEO"]
const dealNames = [
  "Annual supply contract",
  "Pilot program",
  "Website rebuild",
  "Q3 restock",
  "Support plan",
  "Expansion",
]
const notes = [
  ["call", "Intro call. Interested in monthly delivery, wants pricing by Friday."],
  ["email", "Sent the proposal and the product sheet."],
  ["meeting", "Site visit with the operations team. They want a trial in two branches."],
  ["note", "Decision maker is the finance lead. Budget approved for next quarter."],
  ["call", "Follow-up: asked for net-30 terms."],
] as const
let crmCount = 0
const customerIds: string[] = []
for (const [i, [name, tags, status]] of accounts.entries()) {
  const owner = reps[i % reps.length]!
  const created = daysAgo(80 - i * 6)
  const domain = name.toLowerCase().replace(/[^a-z]+/g, "")
  const [c] = await db
    .insert(customer)
    .values({
      orgId: org.id,
      kind: "company",
      name,
      email: `hello@${domain}.example`,
      phone: `+1 555 01${String(10 + i).padStart(2, "0")}`,
      website: `https://${domain}.example`,
      status,
      ownerId: owner.id,
      tags: tags.split(", "),
      createdBy: owner.id,
      createdAt: created,
      updatedAt: daysAgo(Math.max(0, 40 - i * 3)),
    })
    .returning()
  if (!c) continue
  crmCount++
  customerIds.push(c.id)
  const contactCount = 1 + (i % 3)
  for (let k = 0; k < contactCount; k++) {
    const person = `${pick(first)} ${pick(last)}`
    await db.insert(customerContact).values({
      orgId: org.id,
      customerId: c.id,
      name: person,
      title: roles[(i + k) % roles.length],
      email: `${person.toLowerCase().replace(/\W+/g, ".")}@${domain}.example`,
      isPrimary: k === 0,
    })
  }
  await db.insert(crmActivity).values({
    orgId: org.id,
    customerId: c.id,
    kind: "system",
    body: `${owner.name} added ${name}`,
    createdBy: owner.id,
    occurredAt: created,
  })
  for (let k = 0; k < 2 + (i % 3); k++) {
    const [kind, body] = notes[(i + k) % notes.length]!
    await db.insert(crmActivity).values({
      orgId: org.id,
      customerId: c.id,
      kind,
      body,
      createdBy: owner.id,
      occurredAt: daysAgo(Math.max(1, 70 - i * 5 - k * 6)),
    })
  }
  if (status === "inactive") continue
  const stages = ["new", "qualified", "proposal", "won", "lost"] as const
  for (let k = 0; k < 1 + (i % 2); k++) {
    const stage = stages[(i + k * 2) % stages.length]!
    const closed = stage === "won" || stage === "lost"
    const close = new Date(now + (((i * 7 + k * 11) % 60) - 15) * DAY).toISOString().slice(0, 10)
    await db.insert(deal).values({
      orgId: org.id,
      customerId: c.id,
      title: dealNames[(i + k) % dealNames.length]!,
      valueCents: (1500 + ((i * 3917 + k * 2711) % 48000)) * 100,
      currency: i % 5 === 4 ? "EUR" : "USD",
      stage,
      ownerId: owner.id,
      expectedCloseOn: close,
      closedAt: closed ? daysAgo(5 + i) : null,
      createdBy: owner.id,
      createdAt: daysAgo(40 - i),
    })
  }
}

// ---------- Tasks & projects ----------
const day = (offset: number) => new Date(now + offset * DAY).toISOString().slice(0, 10)
const team = [people[0]!, ...people.slice(1, 6)]
const projectsSeed = [
  {
    name: "Second branch opening",
    description: "Lease, fit-out, hiring and launch for the Makati branch.",
  },
  {
    name: "Year-end close",
    description: "Inventory count, reconciliations and reports for the auditors.",
  },
  { name: "Website refresh", description: "New product pages and online ordering." },
]
let taskCount = 0
for (const [pi, ps] of projectsSeed.entries()) {
  const [p] = await db
    .insert(project)
    .values({ orgId: org.id, ...ps, createdBy: owner.id, createdAt: daysAgo(30 - pi * 8) })
    .returning()
  if (!p) continue
  const titles = [
    [
      "Sign the lease",
      "Order signage",
      "Hire 4 staff",
      "Set up POS terminals",
      "Soft launch",
      "Opening day promo",
    ],
    [
      "Full stock count",
      "Reconcile bank accounts",
      "Chase unpaid invoices",
      "Prepare audit pack",
      "File year-end reports",
    ],
    [
      "Write product copy",
      "Photograph new range",
      "Set up online payments",
      "Test checkout on mobile",
    ],
  ][pi]!
  for (const [ti, title] of titles.entries()) {
    const status = ti < 2 ? "done" : ti === 2 ? "in_progress" : "todo"
    const [t] = await db
      .insert(task)
      .values({
        orgId: org.id,
        projectId: p.id,
        title,
        status,
        priority: ti === 3 ? "high" : ti === 4 && pi === 1 ? "urgent" : "normal",
        assigneeId: team[(ti + pi) % team.length]!.id,
        dueOn: day(ti * 4 - 6 + pi * 3),
        completedAt: status === "done" ? daysAgo(6 - ti) : null,
        createdBy: owner.id,
        createdAt: daysAgo(25 - ti),
      })
      .returning()
    if (!t) continue
    taskCount++
    if (ti === 3)
      await db.insert(taskChecklistItem).values(
        ["Get quotes", "Pick a supplier", "Install", "Train staff"].map((text, position) => ({
          orgId: org.id,
          taskId: t.id,
          text,
          position,
          done: position < 2,
        })),
      )
    if (ti === 2)
      await db.insert(taskComment).values({
        orgId: org.id,
        taskId: t.id,
        body: "Two candidates confirmed for interviews on Thursday.",
        authorId: team[1]!.id,
        createdAt: daysAgo(2),
      })
  }
}
// Loose tasks for the owner, so "My tasks" has every bucket.
const mine: [string, number | null, "low" | "normal" | "high" | "urgent"][] = [
  ["Approve supplier payments", -2, "urgent"],
  ["Review weekly sales report", 0, "high"],
  ["Call Bluebay Foods about renewal", 0, "normal"],
  ["Update staff schedule", 3, "normal"],
  ["Renew business permit", 20, "high"],
  ["Read the new tax guidelines", null, "low"],
]
for (const [title, offset, priority] of mine) {
  await db.insert(task).values({
    orgId: org.id,
    title,
    priority,
    assigneeId: owner.id,
    dueOn: offset === null ? null : day(offset),
    createdBy: people[1]!.id,
  })
  taskCount++
}
await db.insert(task).values({
  orgId: org.id,
  title: "Weekly cash count",
  assigneeId: owner.id,
  dueOn: day(1),
  recurrence: "weekly",
  createdBy: owner.id,
})
taskCount++

// ---------- Invoices & quotes ----------
await db.insert(invoiceSettings).values({
  orgId: org.id,
  businessName: "Northwind Trading Inc.",
  businessDetails: "88 Ayala Ave, Makati City\nTIN 123-456-789-000",
  paymentInstructions: "BDO Unibank · Account 0012-3456-7890 · Northwind Trading Inc.",
  footer: "Thank you for your business.",
  defaultTaxRateBp: 1200,
  defaultCurrency: "USD",
})
const catalog = [
  ["Monthly supply: coffee beans (kg)", 4500],
  ["Delivery and handling", 2500],
  ["Barista training session", 18000],
  ["Espresso machine service", 9500],
  ["Paper cups (case of 1,000)", 6200],
] as const
const docs: {
  kind: "invoice" | "quote"
  issued: number
  due: number
  paid?: "full" | "part"
  status?: string
}[] = [
  { kind: "invoice", issued: -50, due: -20, paid: "full" },
  { kind: "invoice", issued: -40, due: -10, paid: "full" },
  { kind: "invoice", issued: -35, due: -5 },
  { kind: "invoice", issued: -25, due: -2, paid: "part" },
  { kind: "invoice", issued: -12, due: 18, paid: "part" },
  { kind: "invoice", issued: -6, due: 24 },
  { kind: "invoice", issued: -2, due: 28 },
  { kind: "invoice", issued: 0, due: 30, status: "draft" },
  { kind: "quote", issued: -20, due: 10, status: "accepted" },
  { kind: "quote", issued: -4, due: 26 },
  { kind: "quote", issued: -1, due: 29, status: "draft" },
]
let invNo = 0
let quoteNo = 0
for (const [i, d] of docs.entries()) {
  const lines = computeTotals(
    [0, 1, 2].slice(0, 1 + (i % 3)).map((k) => {
      const [description, price] = catalog[(i + k) % catalog.length]!
      return {
        description,
        quantityMilli: (1 + ((i + k) % 4)) * 1000,
        unitPriceCents: price,
        taxRateBp: 1200,
      }
    }),
  )
  const [row] = await db
    .insert(invoice)
    .values({
      orgId: org.id,
      kind: d.kind,
      customerId: customerIds[i % customerIds.length]!,
      issueDate: day(d.issued),
      dueOn: day(d.due),
      currency: "USD",
      subtotalCents: lines.subtotalCents,
      taxCents: lines.taxCents,
      totalCents: lines.totalCents,
      terms: d.kind === "quote" ? "Prices valid for 30 days." : "Payment due within 30 days.",
      createdBy: owner.id,
      createdAt: daysAgo(-d.issued),
    })
    .returning()
  if (!row) continue
  // Lines go in while it's a draft: the database refuses them once it's sent.
  await db
    .insert(invoiceLine)
    .values(
      lines.lines.map((l, position) => ({ ...l, position, orgId: org.id, invoiceId: row.id })),
    )
  if (d.status === "draft") continue
  const n = d.kind === "invoice" ? ++invNo : ++quoteNo
  await db
    .update(invoice)
    .set({
      status: d.status === "accepted" ? "accepted" : "sent",
      number: `${d.kind === "invoice" ? "INV-" : "QUO-"}${String(n).padStart(4, "0")}`,
      sentAt: daysAgo(-d.issued),
      publicToken: crypto.randomUUID().replace(/-/g, "").slice(0, 24),
    })
    .where(eq(invoice.id, row.id))
  if (d.paid) {
    const amount = d.paid === "full" ? lines.totalCents : Math.round(lines.totalCents / 2)
    await db.insert(payment).values({
      orgId: org.id,
      invoiceId: row.id,
      amountCents: amount,
      paidOn: day(d.paid === "full" ? d.due - 3 : d.issued + 5),
      method: i % 2 ? "bank_transfer" : "card",
      createdBy: owner.id,
    })
    await db.update(invoice).set({ amountPaidCents: amount }).where(eq(invoice.id, row.id))
  }
}
await db
  .update(invoiceSettings)
  .set({ nextInvoiceNumber: invNo + 1, nextQuoteNumber: quoteNo + 1 })
  .where(eq(invoiceSettings.orgId, org.id))

// ---------- Inventory ----------
const [warehouse, storeA, storeB] = await db
  .insert(location)
  .values([
    { orgId: org.id, name: "Main warehouse", address: "Lot 4, Pasig Industrial Park" },
    { orgId: org.id, name: "Makati store", address: "88 Ayala Ave" },
    { orgId: org.id, name: "BGC store", address: "5th Ave, Bonifacio Global City" },
  ])
  .returning()
const stockSeed = [
  ["BEAN-HOUSE-1KG", "House blend beans", "Coffee", "kg", 1250, 2200, 20, 60, [80, 12, 9]],
  ["BEAN-SO-ETH", "Ethiopia single origin", "Coffee", "kg", 1900, 3400, 10, 30, [14, 3, 2]],
  ["MILK-WHOLE-1L", "Whole milk", "Dairy", "L", 120, 0, 40, 120, [60, 18, 25]],
  ["MILK-OAT-1L", "Oat milk", "Dairy", "L", 260, 0, 24, 72, [10, 4, 2]],
  ["CUP-12OZ", "Paper cup 12oz", "Packaging", "pcs", 6, 0, 1000, 5000, [6000, 900, 400]],
  ["LID-12OZ", "Lid 12oz", "Packaging", "pcs", 4, 0, 1000, 5000, [5200, 700, 650]],
  ["SYR-VAN-750", "Vanilla syrup 750ml", "Syrups", "bottle", 520, 0, 6, 24, [0, 2, 1]],
  ["TEE-LOGO-M", "Logo t-shirt (M)", "Merch", "pcs", 350, 899, 5, 20, [30, 6, 0]],
] as const
let productCount = 0
const balances = new Map<string, number>()
const productBySku = new Map<string, { id: string; name: string; priceCents: number }>()
for (const [i, [sku, name, category, unit, cost, price, rp, rq, qtys]] of stockSeed.entries()) {
  const [p] = await db
    .insert(product)
    .values({
      orgId: org.id,
      sku,
      name,
      category,
      unit,
      currency: "USD",
      costCents: cost,
      priceCents: price,
      reorderPointMilli: rp * 1000,
      reorderQtyMilli: rq * 1000,
    })
    .returning()
  if (!p || !warehouse || !storeA || !storeB) continue
  productCount++
  productBySku.set(sku, p)
  const move = async (
    loc: string,
    kind: "receive" | "issue" | "transfer_out" | "transfer_in" | "count",
    qty: number,
    daysBack: number,
    extra: { reason?: string; reference?: string; transferId?: string } = {},
  ) => {
    const key = `${p.id}:${loc}`
    const after = (balances.get(key) ?? 0) + qty
    balances.set(key, after)
    await db.insert(stockMovement).values({
      orgId: org.id,
      productId: p.id,
      locationId: loc,
      kind,
      quantityMilli: qty,
      balanceAfterMilli: after,
      createdBy: people[(i % 4) + 1]?.id ?? owner.id,
      createdAt: daysAgo(daysBack),
      ...extra,
    })
  }
  const [w, a, b] = qtys.map((q) => q * 1000) as [number, number, number]
  // Received into the warehouse, sent out to the stores, some sold.
  const totalIn = w + a + b + (a + b) / 2
  await move(warehouse.id, "receive", totalIn, 40, { reference: `PO-${2400 + i}` })
  for (const [loc, qty, days] of [
    [storeA.id, a, 30],
    [storeB.id, b, 28],
  ] as const) {
    const moved = qty + qty / 2
    if (moved <= 0) continue
    const transferId = crypto.randomUUID()
    await move(warehouse.id, "transfer_out", -moved, days, { transferId })
    await move(loc, "transfer_in", moved, days, { transferId })
    await move(loc, "issue", -(qty / 2), days - 10, { reason: "sold" })
  }
  if (i === 0) await move(warehouse.id, "count", 0, 3)
  for (const [loc] of [[warehouse.id], [storeA.id], [storeB.id]]) {
    const qty = balances.get(`${p.id}:${loc}`) ?? 0
    await db
      .insert(stockLevel)
      .values({ orgId: org.id, productId: p.id, locationId: loc, quantityMilli: qty })
  }
}

// ---------- Orders ----------
const orderSeed: {
  status: "draft" | "confirmed" | "fulfilled" | "cancelled"
  daysBack: number
  wanted: number
  items: [string, number][]
}[] = [
  {
    status: "fulfilled",
    daysBack: 20,
    wanted: -15,
    items: [
      ["CUP-12OZ", 500],
      ["LID-12OZ", 500],
    ],
  },
  {
    status: "fulfilled",
    daysBack: 12,
    wanted: -8,
    items: [
      ["CUP-12OZ", 300],
      ["LID-12OZ", 300],
    ],
  },
  {
    status: "confirmed",
    daysBack: 4,
    wanted: -1,
    items: [
      ["BEAN-HOUSE-1KG", 10],
      ["MILK-WHOLE-1L", 12],
    ],
  },
  {
    status: "confirmed",
    daysBack: 2,
    wanted: 3,
    items: [
      ["BEAN-SO-ETH", 4],
      ["SYR-VAN-750", 2],
    ],
  },
  { status: "draft", daysBack: 0, wanted: 7, items: [["TEE-LOGO-M", 6]] },
  { status: "cancelled", daysBack: 9, wanted: -4, items: [["MILK-OAT-1L", 24]] },
]
let orderNo = 0
for (const [i, o] of orderSeed.entries()) {
  const items = o.items.map(([sku, qty]) => ({ p: productBySku.get(sku)!, qtyMilli: qty * 1000 }))
  const lines = computeTotals(
    items.map(({ p, qtyMilli }) => ({
      productId: p.id,
      description: p.name,
      quantityMilli: qtyMilli,
      unitPriceCents: p.priceCents || 150,
      taxRateBp: 1200,
    })),
  )
  const number = `SO-${String(++orderNo).padStart(4, "0")}`
  const by = people[(i % 3) + 1] ?? people[0]!
  const [row] = await db
    .insert(salesOrder)
    .values({
      orgId: org.id,
      number,
      customerId: customerIds[(i + 2) % customerIds.length]!,
      orderDate: day(-o.daysBack),
      requestedOn: day(o.wanted),
      locationId: warehouse?.id,
      currency: "USD",
      subtotalCents: lines.subtotalCents,
      taxCents: lines.taxCents,
      totalCents: lines.totalCents,
      createdBy: by.id,
      createdAt: daysAgo(o.daysBack),
    })
    .returning()
  if (!row || !warehouse) continue
  await db
    .insert(salesOrderLine)
    .values(lines.lines.map((l, position) => ({ ...l, position, orgId: org.id, orderId: row.id })))
  const ev = (
    kind: "created" | "confirmed" | "fulfilled" | "cancelled",
    body: string,
    back: number,
  ) =>
    db.insert(salesOrderEvent).values({
      orgId: org.id,
      orderId: row.id,
      kind,
      body,
      createdBy: by.id,
      createdAt: daysAgo(back),
    })
  await ev("created", `${by.name} created the order`, o.daysBack)
  if (o.status === "draft") continue
  if (o.status === "cancelled") {
    await ev(
      "cancelled",
      `${by.name} cancelled the order: Customer found another supplier`,
      o.daysBack - 1,
    )
    await db
      .update(salesOrder)
      .set({
        status: "cancelled",
        cancelledAt: daysAgo(o.daysBack - 1),
        cancelReason: "Customer found another supplier",
      })
      .where(eq(salesOrder.id, row.id))
    continue
  }
  await ev("confirmed", `${by.name} confirmed the order`, o.daysBack - 0.5)
  if (o.status === "confirmed") {
    await db
      .update(salesOrder)
      .set({ status: "confirmed", confirmedAt: daysAgo(o.daysBack - 0.5) })
      .where(eq(salesOrder.id, row.id))
    continue
  }
  // Fulfilled: take the stock out of the warehouse, keeping the ledger and levels in step.
  for (const { p, qtyMilli } of items) {
    const key = `${p.id}:${warehouse.id}`
    const after = (balances.get(key) ?? 0) - qtyMilli
    balances.set(key, after)
    await db.insert(stockMovement).values({
      orgId: org.id,
      productId: p.id,
      locationId: warehouse.id,
      kind: "issue",
      quantityMilli: -qtyMilli,
      balanceAfterMilli: after,
      reason: "sold",
      reference: number,
      createdBy: by.id,
      createdAt: daysAgo(o.daysBack - 2),
    })
    await db
      .update(stockLevel)
      .set({ quantityMilli: after })
      .where(and(eq(stockLevel.productId, p.id), eq(stockLevel.locationId, warehouse.id)))
  }
  await ev(
    "fulfilled",
    `${by.name} fulfilled the order: ${items.length} product lines shipped from ${warehouse.name}`,
    o.daysBack - 2,
  )
  await db
    .update(salesOrder)
    .set({
      status: "fulfilled",
      confirmedAt: daysAgo(o.daysBack - 0.5),
      fulfilledAt: daysAgo(o.daysBack - 2),
    })
    .where(eq(salesOrder.id, row.id))
}
await db.insert(orderSettings).values({ orgId: org.id, nextNumber: orderNo + 1 })

// ---------- Bookings ----------
const TZ = "Asia/Manila"
await db.insert(bookingSettings).values({
  orgId: org.id,
  timeZone: TZ,
  slotMinutes: 30,
  minNoticeMinutes: 60,
  publicEnabled: true,
  publicSlug: crypto.randomUUID().replace(/-/g, "").slice(0, 12),
})
const [ana, room] = await db
  .insert(bookingResource)
  .values([
    { orgId: org.id, name: owner.name, userId: owner.id },
    { orgId: org.id, name: "Training room" },
  ])
  .returning()
const [tasting, training] = await db
  .insert(bookingService)
  .values([
    {
      orgId: org.id,
      name: "Coffee tasting",
      description: "Try three single origins with our roaster.",
      durationMinutes: 45,
      bufferMinutes: 15,
      priceCents: 1500,
      currency: "USD",
    },
    {
      orgId: org.id,
      name: "Barista training",
      description: "Two hours on espresso and milk.",
      durationMinutes: 120,
      bufferMinutes: 30,
      priceCents: 9000,
      currency: "USD",
      resourceIds: room ? [room.id] : [],
    },
  ])
  .returning()
let bookingCount = 0
if (ana && room && tasting && training) {
  for (const r of [ana, room])
    await db.insert(bookingHours).values(
      [1, 2, 3, 4, 5, 6].map((weekday) => ({
        orgId: org.id,
        resourceId: r.id,
        weekday,
        startMinute: weekday === 6 ? 600 : 540,
        endMinute: weekday === 6 ? 840 : 1080,
      })),
    )
  const t0 = todayIn(TZ)
  const plan: [
    number,
    string,
    typeof ana,
    typeof tasting,
    string,
    "confirmed" | "pending" | "completed" | "no_show" | "cancelled",
    "staff" | "online",
  ][] = [
    [-3, "10:00", ana, tasting, "Paolo Cruz", "completed", "online"],
    [-2, "14:00", room, training, "Bluebay Cafe team", "completed", "staff"],
    [-1, "11:00", ana, tasting, "Mae Santos", "no_show", "online"],
    [0, "15:00", ana, tasting, "Jonah Lim", "confirmed", "online"],
    [1, "09:00", room, training, "Kestrel Labs", "confirmed", "staff"],
    [1, "13:00", ana, tasting, "Iris Tan", "pending", "online"],
    [2, "10:30", ana, tasting, "Rafa Reyes", "confirmed", "online"],
    [3, "16:00", ana, tasting, "Bea Ramos", "cancelled", "online"],
    [4, "14:00", room, training, "Orchid Hotels", "confirmed", "staff"],
  ]
  for (const [d, hhmm, res, svc, name, status, source] of plan) {
    const [h, m] = hhmm.split(":").map(Number) as [number, number]
    const start = zonedToUtc(addDay(t0, d), h * 60 + m, TZ)
    if (!start) continue
    const end = new Date(start.getTime() + svc.durationMinutes * 60_000)
    await db.insert(booking).values({
      orgId: org.id,
      serviceId: svc.id,
      resourceId: res.id,
      customerName: name,
      customerEmail: `${name.toLowerCase().replace(/\W+/g, ".")}@demo.test`,
      startsAt: start,
      endsAt: end,
      blockedUntil: new Date(end.getTime() + svc.bufferMinutes * 60_000),
      status,
      source,
      cancelReason: status === "cancelled" ? "Something came up" : null,
      manageToken: crypto.randomUUID().replace(/-/g, "").slice(0, 24),
      createdBy: source === "staff" ? owner.id : null,
    })
    bookingCount++
  }
}

// ---------- Point of sale ----------
const POS_TAX = { taxRateBp: 1200, pricesIncludeTax: true }
const menu = [
  ["CAFE-LATTE-12", "Latte 12oz", 450, 400],
  ["CAFE-COLDBREW-16", "Cold brew 16oz", 500, 300],
  ["CAFE-CROISSANT", "Butter croissant", 325, 150],
  ["CAFE-COOKIE", "Choc chip cookie", 175, 150],
] as const
let posSales = 0
let posShifts = 0
if (storeA && storeB) {
  await db.insert(posSettings).values({
    orgId: org.id,
    currency: "USD",
    taxRateBp: POS_TAX.taxRateBp,
    pricesIncludeTax: true,
    maxDiscountBp: 1000,
    timeZone: TZ,
    receiptHeader: "Northwind Coffee\n88 Ayala Ave, Makati",
    receiptFooter: "Thank you! Returns within 7 days with this receipt.",
  })
  const items: { id: string; name: string; priceCents: number }[] = []
  const level = new Map<string, number>()
  for (const [sku, name, price, qty] of menu) {
    const [p] = await db
      .insert(product)
      .values({
        orgId: org.id,
        sku,
        name,
        category: "Cafe",
        unit: "pcs",
        currency: "USD",
        priceCents: price,
        costCents: Math.round(price * 0.3),
      })
      .returning()
    if (!p) continue
    items.push(p)
    productCount++
    for (const loc of [storeA.id, storeB.id]) {
      level.set(`${p.id}:${loc}`, qty * 1000)
      await db.insert(stockMovement).values({
        orgId: org.id,
        productId: p.id,
        locationId: loc,
        kind: "receive",
        quantityMilli: qty * 1000,
        balanceAfterMilli: qty * 1000,
        reference: "Opening stock",
        createdBy: owner.id,
        createdAt: daysAgo(10),
      })
    }
  }
  const registers = await db
    .insert(posRegister)
    .values([
      { orgId: org.id, name: "Makati counter", locationId: storeA.id },
      { orgId: org.id, name: "BGC counter", locationId: storeB.id },
    ])
    .returning()
  let receipt = 0
  const t0 = todayIn(TZ)
  const plan: [number, number, number][] = [
    // [register, days ago, sales]
    [0, 6, 9],
    [0, 5, 11],
    [0, 4, 8],
    [0, 3, 12],
    [0, 2, 10],
    [0, 1, 9],
    [1, 3, 6],
    [1, 2, 7],
    [1, 1, 5],
    [0, 0, 6],
  ]
  for (const [ri, d, n] of plan) {
    const reg = registers[ri]
    const opened = zonedToUtc(addDay(t0, -d), 7 * 60 + 45, TZ)
    if (!reg || !opened) continue
    const cashier = people[((ri + d) % 3) + 1] ?? owner
    const float = 5000
    const [shift] = await db
      .insert(posShift)
      .values({
        orgId: org.id,
        registerId: reg.id,
        openingFloatCents: float,
        openedBy: cashier.id,
        openedAt: opened,
      })
      .returning()
    if (!shift) continue
    posShifts++
    let cash = float
    let firstCardSale: { id: string; lineId: string; totalCents: number } | null = null
    for (let k = 0; k < n; k++) {
      const at = new Date(opened.getTime() + (30 + k * 45 + Math.random() * 20) * 60_000)
      if (d === 0 && at.getTime() > now) break
      const picks = [...items]
        .sort(() => Math.random() - 0.5)
        .slice(0, 1 + Math.floor(Math.random() * 3))
      const cart = computeCart(
        picks.map((p) => ({
          productId: p.id,
          description: p.name,
          quantityMilli: (1 + Math.floor(Math.random() * 2)) * 1000,
          unitPriceCents: p.priceCents,
          discountBp: 0,
        })),
        POS_TAX,
      )
      const number = `R-${String(++receipt).padStart(5, "0")}`
      const [sale] = await db
        .insert(posSale)
        .values({
          orgId: org.id,
          number,
          clientKey: crypto.randomUUID(),
          shiftId: shift.id,
          registerId: reg.id,
          currency: "USD",
          subtotalCents: cart.subtotalCents,
          discountCents: cart.discountCents,
          taxCents: cart.taxCents,
          totalCents: cart.totalCents,
          cashierId: cashier.id,
          createdAt: at,
        })
        .returning()
      if (!sale) continue
      posSales++
      const lines = await db
        .insert(posSaleLine)
        .values(
          cart.lines.map((l, position) => ({
            orgId: org.id,
            saleId: sale.id,
            position,
            productId: l.productId,
            description: l.description,
            quantityMilli: l.quantityMilli,
            unitPriceCents: l.unitPriceCents,
            discountBp: 0,
            discountCents: 0,
            taxRateBp: l.taxRateBp,
            taxCents: l.taxCents,
            totalCents: l.totalCents,
          })),
        )
        .returning()
      for (const l of cart.lines) {
        const key = `${l.productId}:${reg.locationId}`
        const after = (level.get(key) ?? 0) - l.quantityMilli
        level.set(key, after)
        await db.insert(stockMovement).values({
          orgId: org.id,
          productId: l.productId,
          locationId: reg.locationId,
          kind: "issue",
          quantityMilli: -l.quantityMilli,
          balanceAfterMilli: after,
          reason: "sold",
          reference: number,
          createdBy: cashier.id,
          createdAt: at,
        })
      }
      if (Math.random() < 0.55) {
        const tendered = Math.ceil(sale.totalCents / 500) * 500
        await db.insert(posPayment).values({
          orgId: org.id,
          saleId: sale.id,
          tender: "cash",
          amountCents: sale.totalCents,
          tenderedCents: tendered,
          changeCents: tendered - sale.totalCents,
        })
        cash += sale.totalCents
      } else {
        await db.insert(posPayment).values({
          orgId: org.id,
          saleId: sale.id,
          tender: "card",
          amountCents: sale.totalCents,
          tenderedCents: sale.totalCents,
          reference: `VISA ${1000 + Math.floor(Math.random() * 9000)}`,
        })
        if (!firstCardSale && lines[0])
          firstCardSale = { id: sale.id, lineId: lines[0].id, totalCents: lines[0].totalCents }
      }
    }
    // One card refund two days ago, so the refund screens have something to show.
    if (d === 2 && ri === 0 && firstCardSale) {
      const [r] = await db
        .insert(posRefund)
        .values({
          orgId: org.id,
          saleId: firstCardSale.id,
          shiftId: shift.id,
          tender: "card",
          amountCents: firstCardSale.totalCents,
          reason: "Wrong order",
          restocked: false,
          createdBy: owner.id,
          createdAt: new Date(opened.getTime() + 6 * 3_600_000),
        })
        .returning()
      if (r) {
        const [line] = await db
          .select()
          .from(posSaleLine)
          .where(eq(posSaleLine.id, firstCardSale.lineId))
        await db.insert(posRefundLine).values({
          orgId: org.id,
          refundId: r.id,
          saleLineId: firstCardSale.lineId,
          quantityMilli: line?.quantityMilli ?? 1000,
          amountCents: firstCardSale.totalCents,
        })
        await db
          .update(posSaleLine)
          .set({
            refundedQtyMilli: line?.quantityMilli ?? 1000,
            refundedCents: firstCardSale.totalCents,
          })
          .where(eq(posSaleLine.id, firstCardSale.lineId))
        await db
          .update(posSale)
          .set({ refundedCents: firstCardSale.totalCents })
          .where(eq(posSale.id, firstCardSale.id))
      }
    }
    if (d === 0) continue // Today's shift stays open.
    const counted = d === 3 && ri === 0 ? cash - 250 : cash
    await db
      .update(posShift)
      .set({
        status: "closed",
        expectedCashCents: cash,
        countedCashCents: counted,
        varianceCents: counted - cash,
        closingNote: counted !== cash ? "Busy lunch rush" : null,
        closedBy: cashier.id,
        closedAt: new Date(opened.getTime() + 10 * 3_600_000),
      })
      .where(eq(posShift.id, shift.id))
  }
  for (const [key, qty] of level) {
    const [productId, locationId] = key.split(":") as [string, string]
    await db.insert(stockLevel).values({ orgId: org.id, productId, locationId, quantityMilli: qty })
  }
  await db
    .update(posSettings)
    .set({ nextNumber: receipt + 1 })
    .where(eq(posSettings.orgId, org.id))
}

// ---------- Staff & HR ----------
await db
  .insert(hrSettings)
  .values({ orgId: org.id, timeZone: TZ, workDays: [1, 2, 3, 4, 5], weeklyHours: 40 })
const depts = await db
  .insert(hrDepartment)
  .values(["Leadership", "Stores", "Warehouse", "Finance"].map((name) => ({ orgId: org.id, name })))
  .returning()
const [vacationType, sickType, unpaidType] = await db
  .insert(leaveType)
  .values([
    { orgId: org.id, name: "Vacation", allowanceHalfDays: 30 },
    { orgId: org.id, name: "Sick", allowanceHalfDays: 20 },
    { orgId: org.id, name: "Unpaid", allowanceHalfDays: null, paid: false },
  ])
  .returning()
await db.insert(hrHoliday).values(
  [
    ["2026-11-30", "Bonifacio Day"],
    ["2026-12-08", "Feast of the Immaculate Conception"],
    ["2026-12-25", "Christmas Day"],
    ["2026-12-30", "Rizal Day"],
    ["2027-01-01", "New Year's Day"],
  ].map(([day, name]) => ({ orgId: org.id, day: day as string, name: name as string })),
)
const titles = [
  "Operations Manager",
  "Store Lead",
  "Barista",
  "Barista",
  "Warehouse Lead",
  "Stock Clerk",
  "Accountant",
  "Barista",
  "Driver",
]
const staffIds: string[] = []
let lead: string | null = null
for (const [i, p] of people.slice(0, 10).entries()) {
  const dept = depts[i === 0 ? 0 : i <= 4 || i === 8 ? 1 : i <= 6 || i === 9 ? 2 : 3]
  const [e] = await db
    .insert(employee)
    .values({
      orgId: org.id,
      userId: p.id,
      name: p.name,
      workEmail: p.email,
      jobTitle: i === 0 ? "Owner" : titles[i - 1],
      departmentId: dept?.id,
      managerId: i === 0 ? null : i === 1 ? staffIds[0] : lead,
      employmentType: i === 8 ? "part_time" : i === 9 ? "contract" : "full_time",
      startDate: addDay(todayIn(TZ), -400 + i * 30),
      payType: i === 0 ? null : i < 3 ? "salary" : "hourly",
      payRateCents: i === 0 ? null : i < 3 ? 4_800_000 : 650 + i * 25,
      payCurrency: i === 0 ? null : "USD",
      emergencyContactName: i === 0 ? null : `${p.name.split(" ")[1]} family`,
      emergencyContactPhone: i === 0 ? null : `0917 555 ${String(1000 + i * 7)}`,
    })
    .returning()
  if (!e) continue
  staffIds.push(e.id)
  if (i === 1) lead = e.id
}
const hrToday = todayIn(TZ)
const leavePlan: [
  number,
  typeof vacationType,
  number,
  number,
  "approved" | "pending" | "rejected",
  string | null,
][] = [
  [2, vacationType, -20, -18, "approved", "Family visit"],
  [4, sickType, -6, -6, "approved", "Flu"],
  [3, vacationType, 0, 1, "approved", "Long weekend"],
  [5, vacationType, 9, 13, "pending", "Trip to Cebu"],
  [6, unpaidType, 16, 16, "pending", "Moving house"],
  [7, vacationType, 3, 4, "rejected", "Inventory count week"],
]
let leaves = 0
const onLeave = new Set<string>()
for (const [i, type, from, to, status, reason] of leavePlan) {
  const emp = staffIds[i]
  if (!emp || !type) continue
  const startDay = addDay(hrToday, from)
  const endDay = addDay(hrToday, to)
  let half = 0
  for (let d = startDay; d <= endDay; d = addDay(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay()
    if (wd !== 0 && wd !== 6) half += 2
  }
  if (!half) continue
  if (status === "approved")
    for (let d = startDay; d <= endDay; d = addDay(d, 1)) onLeave.add(`${emp}:${d}`)
  await db.insert(leaveRequest).values({
    orgId: org.id,
    employeeId: emp,
    leaveTypeId: type.id,
    startDay,
    endDay,
    halfDays: half,
    status,
    reason,
    decidedBy: status === "pending" ? null : owner.id,
    decidedAt: status === "pending" ? null : daysAgo(Math.max(1, -from + 2)),
    decisionNote: status === "rejected" ? "We need everyone for the count, sorry" : null,
    createdBy: people[i]?.id ?? owner.id,
  })
  leaves++
}
let entries = 0
for (const [i, id] of staffIds.slice(1, 8).entries()) {
  for (let d = 13; d >= 0; d--) {
    const day = addDay(hrToday, -d)
    const wd = new Date(`${day}T00:00:00Z`).getUTCDay()
    if (wd === 0 || wd === 6) continue
    if ((i + d) % 9 === 4) continue // a day off here and there
    if (onLeave.has(`${id}:${day}`)) continue
    const inAt = zonedToUtc(day, 7 * 60 + 30 + ((i * 7 + d * 3) % 45), TZ)
    if (!inAt) continue
    const isToday = d === 0
    if (isToday && inAt.getTime() > now) continue
    const outAt = new Date(inAt.getTime() + (8 * 60 + 30 + ((i + d) % 4) * 25) * 60_000)
    const open = isToday && (i % 2 === 0 || outAt.getTime() > now)
    await db.insert(timeEntry).values({
      orgId: org.id,
      employeeId: id,
      clockIn: inAt,
      clockOut: open ? null : outAt,
      createdBy: people[i + 1]?.id ?? owner.id,
    })
    entries++
  }
}

// ---------- Memberships ----------
await db
  .insert(membershipSettings)
  .values({ orgId: org.id, timeZone: TZ, checkInCooldownMinutes: 60, reminderDays: 7 })
const [monthlyPlan, annualPlan, packPlan] = await db
  .insert(membershipPlan)
  .values([
    {
      orgId: org.id,
      name: "Coffee Club monthly",
      description: "One free drink a day, 10% off at the till.",
      priceCents: 2900,
      currency: "USD",
      periodUnit: "month" as const,
      periodCount: 1,
      tillDiscountBp: 1000,
    },
    {
      orgId: org.id,
      name: "Coffee Club annual",
      description: "One free drink a day, 10% off at the till, two months free.",
      priceCents: 29000,
      currency: "USD",
      periodUnit: "year" as const,
      periodCount: 1,
      tillDiscountBp: 1000,
    },
    {
      orgId: org.id,
      name: "Brew class pack",
      description: "Ten barista classes within three months.",
      priceCents: 12000,
      currency: "USD",
      periodUnit: "month" as const,
      periodCount: 3,
      visitLimit: 10,
    },
  ])
  .returning()
const card = () => {
  const a = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
  return Array.from({ length: 24 }, () => a[Math.floor(Math.random() * a.length)]).join("")
}
let memberCount = 0
let visitCount = 0
if (monthlyPlan && annualPlan && packPlan) {
  const t = todayIn(TZ)
  const plan: [string, typeof monthlyPlan, number, "active" | "paused" | "cancelled", boolean][] = [
    // name, plan, started days ago, status, auto-renew
    ["Paolo Cruz", monthlyPlan, 12, "active", true],
    ["Mae Santos", monthlyPlan, 26, "active", false], // ends within a week
    ["Jonah Lim", annualPlan, 140, "active", true],
    ["Iris Tan", packPlan, 20, "active", false],
    ["Rafa Reyes", monthlyPlan, 40, "active", false], // lapsed
    ["Bea Ramos", monthlyPlan, 8, "paused", false],
    ["Leo Garcia", annualPlan, 300, "cancelled", false],
    ["Nina Bautista", packPlan, 5, "active", true],
  ]
  for (const [name, p, ago, status, autoRenew] of plan) {
    const [c] = await db
      .insert(customer)
      .values({
        orgId: org.id,
        kind: "person",
        name,
        email: `${name.toLowerCase().replace(/\W+/g, ".")}@demo.test`,
        status: "active",
        ownerId: owner.id,
      })
      .returning()
    if (!c) continue
    const startedOn = addDay(t, -ago)
    const periodEnd = periodEndFor(startedOn, p)
    const [m] = await db
      .insert(membership)
      .values({
        orgId: org.id,
        customerId: c.id,
        planId: p.id,
        startedOn,
        periodStart: startedOn,
        periodEnd,
        autoRenew,
        cardToken: card(),
        status: status === "cancelled" ? "active" : status,
        pausedOn: status === "paused" ? addDay(t, -2) : null,
        createdBy: owner.id,
      })
      .returning()
    if (!m) continue
    memberCount++
    await db.insert(membershipPeriod).values({
      orgId: org.id,
      membershipId: m.id,
      startDay: startedOn,
      endDay: periodEnd,
      priceCents: p.priceCents,
      currency: p.currency,
      paidVia: ago % 2 ? "card" : "cash",
      createdBy: owner.id,
    })
    await db.insert(membershipEvent).values({
      orgId: org.id,
      membershipId: m.id,
      kind: "started",
      body: `${owner.name} started ${p.name}`,
      createdBy: owner.id,
      createdAt: daysAgo(ago, 0),
    })
    // Visits on most weekdays they were active, up to today.
    const last = periodEnd < t ? periodEnd : addDay(t, -1)
    let n = 0
    for (
      let d = startedOn;
      d <= last && (!p.visitLimit || n < p.visitLimit - 3);
      d = addDay(d, 1)
    ) {
      const wd = new Date(`${d}T00:00:00Z`).getUTCDay()
      if (wd === 0 || Math.random() < (p.visitLimit ? 0.75 : 0.35)) continue
      if (status === "paused" && d >= addDay(t, -2)) break
      const at = zonedToUtc(d, 7 * 60 + Math.floor(Math.random() * 600), TZ)
      if (!at) continue
      await db.insert(membershipCheckIn).values({
        orgId: org.id,
        membershipId: m.id,
        periodStart: startedOn,
        checkedInAt: at,
        method: Math.random() < 0.8 ? "card" : "desk",
        checkedInBy: people[1]?.id ?? owner.id,
      })
      n++
      visitCount++
    }
    if (status === "paused")
      await db.insert(membershipEvent).values({
        orgId: org.id,
        membershipId: m.id,
        kind: "paused",
        body: `${owner.name} paused the membership`,
        createdBy: owner.id,
      })
    if (status === "cancelled") {
      await db
        .update(membership)
        .set({ status: "cancelled", cancelledAt: daysAgo(30), cancelReason: "Moved to Cebu" })
        .where(eq(membership.id, m.id))
      await db.insert(membershipEvent).values({
        orgId: org.id,
        membershipId: m.id,
        kind: "cancelled",
        body: `${owner.name} cancelled it: Moved to Cebu`,
        createdBy: owner.id,
      })
    }
  }
}

// ---------- Features, approvals and expenses ----------
// Earlier guarded writes can already have initialized the feature row.
const business = { currency: "USD", timeZone: TZ }
await db
  .insert(orgFeatures)
  .values({ orgId: org.id, settings: { business } })
  .onConflictDoUpdate({
    target: orgFeatures.orgId,
    set: {
      settings: sql`jsonb_set(${orgFeatures.settings}, '{business}', ${JSON.stringify(business)}::jsonb)`,
    },
  })
// Department heads approve their department's requests.
const [leadershipDept, storesDept, warehouseDept, financeDept] = depts
for (const [d, head] of [
  [leadershipDept, staffIds[0]],
  [storesDept, staffIds[1]],
  [warehouseDept, staffIds[5]],
  [financeDept, staffIds[7]],
] as const)
  if (d && head)
    await db.update(hrDepartment).set({ headEmployeeId: head }).where(eq(hrDepartment.id, d.id))

type SeedStep = {
  approverType: "role" | "department_head"
  approverRole: "owner" | "admin" | null
  approverUserId: null
}
const rule = async (
  name: string,
  where: { minAmountCents?: number; category?: string },
  steps: SeedStep[],
) => {
  const [r] = await db
    .insert(approvalRule)
    .values({
      orgId: org.id,
      docType: "expense",
      name,
      minAmountCents: where.minAmountCents ?? null,
      currency: where.minAmountCents != null ? "USD" : null,
      category: where.category ?? null,
    })
    .returning()
  if (!r) throw new Error("rule insert failed")
  await db
    .insert(approvalRuleStep)
    .values(steps.map((st, position) => ({ orgId: org.id, ruleId: r.id, position, ...st })))
  return { ...r, steps }
}
const head: SeedStep = { approverType: "department_head", approverRole: null, approverUserId: null }
const ownerStep: SeedStep = { approverType: "role", approverRole: "owner", approverUserId: null }
const deptRule = await rule("Department sign-off", { minAmountCents: 20_000 }, [head])
const bigRule = await rule("Big spend", { minAmountCents: 100_000 }, [head, ownerStep])
await rule("Equipment", { category: "equipment" }, [ownerStep])

type ExpenseSeed = {
  ago: number
  cents: number
  category: string
  description: string
  by: number
  dept: typeof storesDept
  status: "approved" | "submitted" | "rejected"
  via?: "cash" | "card" | "bank"
}
const monthly = (
  days: number[],
  cents: () => number,
  category: string,
  description: string,
  via: "card" | "bank",
): ExpenseSeed[] =>
  days.map((ago) => ({
    ago,
    cents: cents(),
    category,
    description,
    by: 7,
    dept: financeDept,
    status: "approved",
    via,
  }))
const expenseSeed: ExpenseSeed[] = [
  ...monthly([85, 55, 25], () => 90_000, "rent", "Shop rent", "bank"),
  ...monthly(
    [80, 50, 20],
    () => 14_500 + Math.floor(Math.random() * 3000),
    "utilities",
    "Electricity and water",
    "bank",
  ),
  ...monthly([70, 42, 12], () => 12_900, "software", "Accounting software", "card"),
  ...Array.from(
    { length: 14 },
    (_, k): ExpenseSeed => ({
      ago: 88 - k * 6,
      cents: 1_500 + Math.floor(Math.random() * 14_000),
      category: pick(["supplies", "supplies", "travel", "meals", "repairs"]),
      description: pick([
        "Cleaning supplies",
        "Cups and lids",
        "Taxi to supplier",
        "Team lunch",
        "Fix grinder hopper",
        "Printer paper",
      ]),
      by: pick([1, 2, 3, 5, 6]),
      dept: pick([storesDept, warehouseDept]),
      status: "approved",
    }),
  ),
  {
    ago: 30,
    cents: 145_000,
    category: "marketing",
    description: "Market stall for the weekend fair",
    by: 2, // The store head (1) reviews the first step.
    dept: storesDept,
    status: "approved",
  },
  {
    ago: 9,
    cents: 64_000,
    category: "repairs",
    description: "Delivery van service",
    by: 9,
    dept: warehouseDept,
    status: "rejected",
  },
  {
    ago: 2,
    cents: 32_500,
    category: "supplies",
    description: "Shelving for the stock room",
    by: 6,
    dept: warehouseDept,
    status: "submitted",
  },
  {
    ago: 1,
    cents: 180_000,
    category: "marketing",
    description: "Window signage and printing",
    by: 2,
    dept: storesDept,
    status: "submitted",
  },
]
let expenseCount = 0
for (const x of expenseSeed) {
  const by = people[x.by]
  if (!by) continue
  const at = daysAgo(x.ago)
  const [e] = await db
    .insert(expense)
    .values({
      orgId: org.id,
      spentOn: addDay(todayIn(TZ), -x.ago),
      amountCents: x.cents,
      currency: "USD",
      category: x.category,
      description: x.description,
      paidVia: x.via ?? pick(["cash", "card"] as const),
      departmentId: x.dept?.id ?? null,
      status: x.status,
      submittedBy: by.id,
      postedAt: x.status === "approved" ? new Date(at.getTime() + 3_600_000) : null,
      createdAt: at,
    })
    .returning()
  if (!e) continue
  expenseCount++
  // Rent and bills are filed by the accountant, who heads Finance: one sign-off from the owner.
  const r = x.cents >= 100_000 ? bigRule : x.cents >= 20_000 ? deptRule : null
  if (!r) continue
  const headUser =
    x.dept?.id === storesDept?.id
      ? people[1]
      : x.dept?.id === warehouseDept?.id
        ? people[5]
        : people[0]
  const decided = x.status !== "submitted"
  const last = r.steps.length - 1
  // A waiting multi-step request has its first sign-off and waits on the next.
  const current = decided ? last : Math.min(1, last)
  // The database accepts a decision only while its step is current and pending.
  await db.transaction(async (tx) => {
    const [req] = await tx
      .insert(approvalRequest)
      .values({
        orgId: org.id,
        docType: "expense",
        docId: e.id,
        title: `$${(x.cents / 100).toFixed(2)} · ${x.description}`,
        link: `/expenses/${e.id}`,
        amountCents: x.cents,
        currency: "USD",
        departmentId: x.dept?.id ?? null,
        category: x.category,
        requesterId: by.id,
        ruleId: r.id,
        steps: r.steps,
        currentStep: 0,
        status: "pending",
        createdAt: at,
      })
      .returning()
    if (!req) throw new Error("approval request insert failed")
    for (let step = 0; step < (decided ? r.steps.length : current); step++) {
      const rejected = step === last && x.status === "rejected"
      const decider = r.steps[step]?.approverType === "role" ? people[0] : headUser
      const decidedAt = new Date(at.getTime() + (step + 1) * 1_800_000)
      await tx.insert(approvalDecision).values({
        orgId: org.id,
        requestId: req.id,
        step,
        deciderId: decider?.id ?? null,
        approved: !rejected,
        note: rejected ? "Wait for the warranty check first" : null,
        decidedAt,
      })
      const finished = rejected || step === last
      await tx
        .update(approvalRequest)
        .set({
          currentStep: finished ? step : step + 1,
          status: rejected ? "rejected" : finished ? "approved" : "pending",
          decidedAt: finished ? decidedAt : null,
        })
        .where(eq(approvalRequest.id, req.id))
    }
  })
}

// ---------- Purchasing ----------
const supplierSeed = [
  ["Highland Coffee Traders", "orders@highland.test", 30, 10, ["BEAN-HOUSE-1KG", "BEAN-SO-ETH"]],
  ["Dairy Fresh Co", "sales@dairyfresh.test", 15, 2, ["MILK-WHOLE-1L", "MILK-OAT-1L"]],
  ["PackRight Supplies", "hello@packright.test", 45, 7, ["CUP-12OZ", "LID-12OZ", "SYR-VAN-750"]],
] as const
const suppliers: Record<string, string> = {}
for (const [name, email, terms, lead, skus] of supplierSeed) {
  const [s] = await db
    .insert(customer)
    .values({
      orgId: org.id,
      kind: "company",
      name,
      email,
      status: "active",
      isCustomer: false,
      isSupplier: true,
      createdBy: owner.id,
      createdAt: daysAgo(120),
    })
    .returning()
  if (!s) continue
  suppliers[name] = s.id
  await db.insert(supplierProfile).values({
    orgId: org.id,
    supplierId: s.id,
    paymentTermsDays: terms,
    leadTimeDays: lead,
    currency: "USD",
  })
  for (const sku of skus) {
    const p = productBySku.get(sku)
    if (!p) continue
    const [row] = await db.select().from(product).where(eq(product.id, p.id))
    await db.insert(supplierPrice).values({
      orgId: org.id,
      supplierId: s.id,
      productId: p.id,
      unitCostCents: Math.round((row?.costCents ?? 0) * 0.96),
      currency: "USD",
    })
    await db.update(product).set({ preferredSupplierId: s.id }).where(eq(product.id, p.id))
  }
}
// Requests over $500 need the department head.
const [prRule] = await db
  .insert(approvalRule)
  .values({
    orgId: org.id,
    docType: "purchase_requisition",
    name: "Department head over $500",
    minAmountCents: 50_000,
    currency: "USD",
  })
  .returning()
if (prRule)
  await db.insert(approvalRuleStep).values({
    orgId: org.id,
    ruleId: prRule.id,
    position: 0,
    approverType: "department_head",
  })

const priceOf = async (supplierId: string, productId: string) =>
  (
    await db
      .select({ c: supplierPrice.unitCostCents })
      .from(supplierPrice)
      .where(and(eq(supplierPrice.supplierId, supplierId), eq(supplierPrice.productId, productId)))
  )[0]?.c ?? 0

let reqNo = 0
let poNo = 0
let grNo = 0
const request = async (
  title: string,
  status: "approved" | "submitted" | "ordered",
  ago: number,
  by: number,
  dept: typeof storesDept,
  items: [string | null, string, number, number][],
) => {
  const total = items.reduce((n, [, , q, c]) => n + q * c, 0)
  const [r] = await db
    .insert(purchaseRequisition)
    .values({
      orgId: org.id,
      number: `PR-${String(++reqNo).padStart(4, "0")}`,
      status,
      title,
      departmentId: dept?.id ?? null,
      currency: "USD",
      estimatedTotalCents: total,
      requestedBy: people[by]?.id ?? owner.id,
      submittedAt: daysAgo(ago),
      decidedAt: status === "submitted" ? null : daysAgo(ago - 1),
      createdAt: daysAgo(ago),
    })
    .returning()
  if (!r) throw new Error("request insert failed")
  const lines = await db
    .insert(purchaseRequisitionLine)
    .values(
      items.map(([sku, desc, q, c], position) => {
        const p = sku ? productBySku.get(sku) : undefined
        return {
          orgId: org.id,
          requisitionId: r.id,
          position,
          productId: p?.id ?? null,
          description: p?.name ?? desc,
          unit: sku?.startsWith("MILK") ? "L" : sku?.startsWith("BEAN") ? "kg" : "pcs",
          quantityMilli: q * 1000,
          estUnitCostCents: c,
        }
      }),
    )
    .returning()
  return { r, lines }
}

const order = async (
  supplier: string,
  status: "draft" | "sent" | "partially_received" | "received",
  ago: number,
  items: { sku: string; qty: number; requestLineId?: string }[],
  requisitionId: string | null,
) => {
  const supplierId = suppliers[supplier]
  if (!supplierId || !warehouse) throw new Error("missing supplier")
  const lines = []
  for (const it of items) {
    const p = productBySku.get(it.sku)
    if (!p) continue
    const cost = await priceOf(supplierId, p.id)
    lines.push({ ...it, productId: p.id, name: p.name, cost })
  }
  const total = lines.reduce((n, l) => n + l.qty * l.cost, 0)
  const [po] = await db
    .insert(purchaseOrder)
    .values({
      orgId: org.id,
      number: `PO-${String(++poNo).padStart(4, "0")}`,
      status: "draft",
      supplierId,
      requisitionId,
      locationId: warehouse.id,
      orderDate: addDay(todayIn(TZ), -ago),
      expectedOn: addDay(todayIn(TZ), -ago + 7),
      currency: "USD",
      subtotalCents: total,
      totalCents: total,
      paymentTermsDays: 30,
      createdBy: owner.id,
      createdAt: daysAgo(ago),
    })
    .returning()
  if (!po) throw new Error("po insert failed")
  const poLines = await db
    .insert(purchaseOrderLine)
    .values(
      lines.map((l, position) => ({
        orgId: org.id,
        purchaseOrderId: po.id,
        position,
        productId: l.productId,
        description: l.name,
        unit: l.sku.startsWith("MILK")
          ? "L"
          : l.sku.startsWith("BEAN")
            ? "kg"
            : l.sku.startsWith("SYR")
              ? "bottle"
              : "pcs",
        quantityMilli: l.qty * 1000,
        unitCostCents: l.cost,
        lineTotalCents: l.qty * l.cost,
        requisitionLineId: l.requestLineId ?? null,
      })),
    )
    .returning()
  if (status !== "draft")
    await db
      .update(purchaseOrder)
      .set({ status: "sent", approvedAt: daysAgo(ago), sentAt: daysAgo(ago) })
      .where(eq(purchaseOrder.id, po.id))
  // Deliveries: everything for "received", the first line for "partially_received".
  const arrived =
    status === "received" ? poLines : status === "partially_received" ? poLines.slice(0, 1) : []
  if (arrived.length) {
    const receivedAgo = Math.max(ago - 5, 1)
    const [gr] = await db
      .insert(goodsReceipt)
      .values({
        orgId: org.id,
        number: `GR-${String(++grNo).padStart(4, "0")}`,
        purchaseOrderId: po.id,
        locationId: warehouse.id,
        receivedOn: addDay(todayIn(TZ), -receivedAgo),
        deliveryNote: `DN-${7000 + grNo}`,
        receivedBy: people[5]?.id ?? owner.id,
        createdAt: daysAgo(receivedAgo),
      })
      .returning()
    for (const l of arrived) {
      if (!gr || !l.productId) continue
      await db.insert(goodsReceiptLine).values({
        orgId: org.id,
        receiptId: gr.id,
        purchaseOrderLineId: l.id,
        productId: l.productId,
        acceptedMilli: l.quantityMilli,
        unitCostCents: l.unitCostCents,
      })
      await db
        .update(purchaseOrderLine)
        .set({ acceptedMilli: l.quantityMilli })
        .where(eq(purchaseOrderLine.id, l.id))
      // Into stock, as the receiving screen would have done.
      const key = `${l.productId}:${warehouse.id}`
      const after = (balances.get(key) ?? 0) + l.quantityMilli
      balances.set(key, after)
      await db.insert(stockMovement).values({
        orgId: org.id,
        productId: l.productId,
        locationId: warehouse.id,
        kind: "receive",
        quantityMilli: l.quantityMilli,
        balanceAfterMilli: after,
        reference: `${po.number} / ${gr.number}`,
        unitCostCents: l.unitCostCents,
        createdBy: people[5]?.id ?? owner.id,
        createdAt: daysAgo(receivedAgo),
      })
      await db
        .update(stockLevel)
        .set({ quantityMilli: after })
        .where(and(eq(stockLevel.productId, l.productId), eq(stockLevel.locationId, warehouse.id)))
    }
    await db
      .update(purchaseOrder)
      .set({ status, receivedAt: status === "received" ? daysAgo(receivedAgo) : null })
      .where(eq(purchaseOrder.id, po.id))
  }
  return po
}

const beansReq = await request("Monthly coffee beans", "ordered", 26, 1, storesDept, [
  ["BEAN-HOUSE-1KG", "", 60, 1200],
  ["BEAN-SO-ETH", "", 30, 1824],
])
await order(
  "Highland Coffee Traders",
  "received",
  25,
  [
    { sku: "BEAN-HOUSE-1KG", qty: 60, requestLineId: beansReq.lines[0]?.id },
    { sku: "BEAN-SO-ETH", qty: 30, requestLineId: beansReq.lines[1]?.id },
  ],
  beansReq.r.id,
)
await order(
  "PackRight Supplies",
  "partially_received",
  9,
  [
    { sku: "CUP-12OZ", qty: 5000 },
    { sku: "LID-12OZ", qty: 5000 },
  ],
  null,
)
await order("Dairy Fresh Co", "sent", 3, [{ sku: "MILK-OAT-1L", qty: 72 }], null)
const syrupReq = await request("Vanilla syrup restock", "ordered", 2, 2, storesDept, [
  ["SYR-VAN-750", "", 24, 499],
])
await order(
  "PackRight Supplies",
  "draft",
  1,
  [{ sku: "SYR-VAN-750", qty: 24, requestLineId: syrupReq.lines[0]?.id }],
  syrupReq.r.id,
)
// Waiting on the warehouse head.
const grinder = await request("Second espresso grinder", "submitted", 1, 6, warehouseDept, [
  [null, "Commercial espresso grinder", 1, 89_000],
])
await db.insert(approvalRequest).values({
  orgId: org.id,
  docType: "purchase_requisition",
  docId: grinder.r.id,
  title: `${grinder.r.number} · ${grinder.r.title}`,
  link: `/purchasing/requests/${grinder.r.id}`,
  amountCents: 89_000,
  currency: "USD",
  departmentId: warehouseDept?.id ?? null,
  requesterId: people[6]?.id ?? owner.id,
  ruleId: prRule?.id ?? null,
  steps: [{ approverType: "department_head", approverRole: null, approverUserId: null }],
  createdAt: daysAgo(1),
})
await db.insert(purchaseSettings).values({
  orgId: org.id,
  requestNext: reqNo + 1,
  orderNext: poNo + 1,
  receiptNext: grNo + 1,
})

// ---------- Bills to pay ----------
const poByNumber = async (n: string) => {
  const [po] = await db
    .select()
    .from(purchaseOrder)
    .where(and(eq(purchaseOrder.orgId, org.id), eq(purchaseOrder.number, n)))
  const lines = po
    ? await db.select().from(purchaseOrderLine).where(eq(purchaseOrderLine.purchaseOrderId, po.id))
    : []
  return { po, lines }
}
let billNo = 0
let payNo = 0
const seedBill = async (
  number: string,
  ref: string,
  ago: number,
  terms: number,
  status: "paid" | "approved" | "on_hold",
  pick: (l: typeof purchaseOrderLine.$inferSelect) => number,
  issues: string[] = [],
) => {
  const { po, lines } = await poByNumber(number)
  if (!po) return null
  const billed = lines.map((l) => ({ l, q: pick(l) })).filter((x) => x.q > 0)
  const subtotal = billed.reduce((n, x) => n + Math.round((x.q * x.l.unitCostCents) / 1000), 0)
  const tax = Math.round(subtotal * 0.12)
  const total = subtotal + tax
  const billDate = addDay(todayIn(TZ), -ago)
  const [b] = await db
    .insert(supplierBill)
    .values({
      orgId: org.id,
      number: `BL-${String(++billNo).padStart(4, "0")}`,
      supplierId: po.supplierId,
      supplierRef: ref,
      purchaseOrderId: po.id,
      status: status === "on_hold" ? "on_hold" : "draft",
      billDate,
      dueDate: addDay(billDate, terms),
      currency: "USD",
      subtotalCents: subtotal,
      taxCents: tax,
      totalCents: total,
      matchIssues: issues,
      createdBy: people[7]?.id ?? owner.id,
      createdAt: daysAgo(ago),
    })
    .returning()
  if (!b) return null
  await db.insert(supplierBillLine).values(
    billed.map((x, position) => ({
      orgId: org.id,
      billId: b.id,
      position,
      purchaseOrderLineId: x.l.id,
      productId: x.l.productId,
      description: x.l.description,
      quantityMilli: x.q,
      unitCostCents: x.l.unitCostCents,
      lineTotalCents: Math.round((x.q * x.l.unitCostCents) / 1000),
    })),
  )
  if (status === "on_hold") return b
  await db
    .update(supplierBill)
    .set({ status: "approved", approvedAt: daysAgo(ago - 1) })
    .where(eq(supplierBill.id, b.id))
  if (status === "paid") {
    const [p] = await db
      .insert(supplierPayment)
      .values({
        orgId: org.id,
        number: `PAY-${String(++payNo).padStart(4, "0")}`,
        billId: b.id,
        supplierId: po.supplierId,
        amountCents: total,
        currency: "USD",
        paidOn: addDay(billDate, terms - 2),
        method: "bank_transfer",
        reference: `BT-${88000 + payNo}`,
        createdBy: people[7]?.id ?? owner.id,
        createdAt: daysAgo(Math.max(ago - terms + 2, 1)),
      })
      .returning()
    await db
      .update(supplierBill)
      .set({ paidCents: total, status: "paid", paidAt: daysAgo(Math.max(ago - terms + 2, 1)) })
      .where(eq(supplierBill.id, b.id))
    if (p)
      await db.insert(moneyEntry).values({
        orgId: org.id,
        occurredAt: p.createdAt,
        amountCents: -total,
        currency: "USD",
        source: "purchase",
        refType: "supplier_payment",
        refId: p.id,
        memo: `${b.number} · ${ref}`,
      })
  }
  return b
}
// Beans: billed on arrival, paid on terms.
await seedBill("PO-0001", "HCT-20931", 19, 15, "paid", (l) => l.acceptedMilli)
// Cups: billed for what arrived, due soon.
await seedBill("PO-0002", "PR-55120", 4, 7, "approved", (l) => l.acceptedMilli)
// Oat milk: billed before it arrived, so it's held (three-way match).
await seedBill("PO-0003", "DF-7781", 1, 15, "on_hold", (l) => l.quantityMilli, [
  "Oat milk: billing 72 L but only 0 L received and not yet billed.",
])
await db
  .insert(payableSettings)
  .values({ orgId: org.id, billNext: billNo + 1, paymentNext: payNo + 1 })

// ---------- Production ----------
// Cold brew is made in the warehouse kitchen: beans, a cup and a lid per bottle.
const bySku = async (sku: string) =>
  (
    await db
      .select()
      .from(product)
      .where(and(eq(product.orgId, org.id), eq(product.sku, sku)))
  )[0]
const [coldBrew, houseBeans, cup12, lid12] = await Promise.all([
  bySku("CAFE-COLDBREW-16"),
  bySku("BEAN-HOUSE-1KG"),
  bySku("CUP-12OZ"),
  bySku("LID-12OZ"),
])
let woCount = 0
if (coldBrew && houseBeans && cup12 && lid12 && warehouse) {
  await db
    .update(product)
    .set({ replenishment: "make_to_stock", reorderPointMilli: 20_000, reorderQtyMilli: 40_000 })
    .where(eq(product.id, coldBrew.id))
  const [recipe] = await db
    .insert(bom)
    .values({
      orgId: org.id,
      productId: coldBrew.id,
      version: 1,
      outputQtyMilli: 20_000,
      createdBy: owner.id,
      createdAt: daysAgo(30),
    })
    .returning()
  if (recipe) {
    const comps = [
      { componentId: houseBeans.id, quantityMilli: 1_200, scrapPercent: 5 },
      { componentId: cup12.id, quantityMilli: 20_000, scrapPercent: 0 },
      { componentId: lid12.id, quantityMilli: 20_000, scrapPercent: 0 },
    ]
    await db
      .insert(bomComponent)
      .values(comps.map((c, position) => ({ orgId: org.id, bomId: recipe.id, position, ...c })))
    await db.insert(bomOperation).values({
      orgId: org.id,
      bomId: recipe.id,
      position: 0,
      name: "Steep, filter and bottle",
      minutes: 40,
      labourRateCents: 900,
    })
    const cost = new Map([
      [houseBeans.id, houseBeans.costCents],
      [cup12.id, cup12.costCents],
      [lid12.id, lid12.costCents],
    ])
    const move = async (
      productId: string,
      qty: number,
      ago: number,
      unitCostCents: number | null,
      reference: string,
    ) => {
      const key = `${productId}:${warehouse.id}`
      const after = (balances.get(key) ?? 0) + qty
      balances.set(key, after)
      await db.insert(stockMovement).values({
        orgId: org.id,
        productId,
        locationId: warehouse.id,
        kind: qty > 0 ? "receive" : "issue",
        quantityMilli: qty,
        balanceAfterMilli: after,
        reason: qty > 0 ? null : "used",
        reference,
        note: qty > 0 ? "Made" : null,
        unitCostCents,
        createdBy: people[5]?.id ?? owner.id,
        createdAt: daysAgo(ago),
      })
      await db
        .insert(stockLevel)
        .values({ orgId: org.id, productId, locationId: warehouse.id, quantityMilli: after })
        .onConflictDoUpdate({
          target: [stockLevel.productId, stockLevel.locationId],
          set: { quantityMilli: after },
        })
    }
    const makeWo = async (qty: number, status: "completed" | "released" | "draft", ago: number) => {
      const number = `WO-${String(++woCount).padStart(4, "0")}`
      const mats = comps.map((c) => ({
        ...c,
        required: Math.ceil((c.quantityMilli * qty * (100 + c.scrapPercent)) / (20_000 * 100)),
      }))
      const minutes = Math.round((40 * qty) / 20_000)
      const done = status === "completed"
      const materialCost = done
        ? mats.reduce(
            (n, m) => n + Math.round((m.required * (cost.get(m.componentId) ?? 0)) / 1000),
            0,
          )
        : 0
      const labour = done ? Math.round((minutes * 900) / 60) : 0
      const [w] = await db
        .insert(workOrder)
        .values({
          orgId: org.id,
          number,
          productId: coldBrew.id,
          bomId: recipe.id,
          status: done ? "in_progress" : status,
          source: status === "draft" ? "low_stock" : "manual",
          locationId: warehouse.id,
          quantityMilli: qty,
          dueOn: addDay(todayIn(TZ), -ago + 3),
          currency: "USD",
          standardMinutes: minutes,
          labourRateCents: 900,
          releasedAt: status === "draft" ? null : daysAgo(ago),
          createdBy: status === "draft" ? null : owner.id,
          createdAt: daysAgo(ago),
        })
        .returning()
      if (!w) return
      await db.insert(workOrderMaterial).values(
        mats.map((m) => ({
          orgId: org.id,
          workOrderId: w.id,
          componentId: m.componentId,
          requiredMilli: m.required,
          issuedMilli: done ? m.required : 0,
          issuedCostCents: done
            ? Math.round((m.required * (cost.get(m.componentId) ?? 0)) / 1000)
            : 0,
        })),
      )
      if (!done) return
      const unitCost = Math.round(((materialCost + labour) * 1000) / qty)
      for (const m of mats) await move(m.componentId, -m.required, ago - 1, null, number)
      await move(coldBrew.id, qty, ago - 1, unitCost, number)
      await db.insert(workOrderCompletion).values({
        orgId: org.id,
        workOrderId: w.id,
        quantityMilli: qty,
        labourMinutes: minutes,
        materialCostCents: materialCost,
        labourCostCents: labour,
        overheadCostCents: 0,
        unitCostCents: unitCost,
        completedBy: people[5]?.id ?? owner.id,
        createdAt: daysAgo(ago - 1),
      })
      await db
        .update(workOrder)
        .set({
          status: "completed",
          producedMilli: qty,
          materialCostCents: materialCost,
          absorbedMaterialCents: materialCost,
          labourMinutes: minutes,
          labourCostCents: labour,
          startedAt: daysAgo(ago),
          completedAt: daysAgo(ago - 1),
        })
        .where(eq(workOrder.id, w.id))
      await db.update(product).set({ costCents: unitCost }).where(eq(product.id, coldBrew.id))
    }
    await makeWo(40_000, "completed", 12)
    await makeWo(60_000, "completed", 5)
    await makeWo(40_000, "released", 1)
    await makeWo(40_000, "draft", 0)
    await db.insert(productionSettings).values({ orgId: org.id, workOrderNext: woCount + 1 })
  }
}

// ---------- Jobs ----------
// Custom work for business customers: fit-outs and machine servicing.
const jobCustomers = await db
  .select({ id: customer.id, name: customer.name })
  .from(customer)
  .where(
    and(eq(customer.orgId, org.id), eq(customer.kind, "company"), eq(customer.isCustomer, true)),
  )
  .limit(3)
const stages = ["Design", "Materials", "Fabrication", "Finishing", "Delivery"]
let jobCount = 0
const seedJob = async (o: {
  customer: { id: string; name: string } | undefined
  title: string
  specs: string
  status: "draft" | "in_progress" | "completed"
  done: number
  pricing: "fixed" | "cost_plus"
  price: number
  estMaterials: number
  estHours: number
  ago: number
  costs: {
    kind: "labour" | "other"
    description: string
    minutes?: number
    amount: number
    by: number
    ago: number
  }[]
  signedOff?: string
}) => {
  if (!o.customer) return
  const labour = o.costs.filter((c) => c.kind === "labour")
  const [j] = await db
    .insert(job)
    .values({
      orgId: org.id,
      number: `JB-${String(++jobCount).padStart(4, "0")}`,
      customerId: o.customer.id,
      title: o.title,
      specs: o.specs,
      status: o.status === "completed" ? "in_progress" : o.status,
      stages,
      stagesDone: o.done,
      pricing: o.pricing,
      quotedPriceCents: o.price,
      markupPercent: 30,
      currency: "USD",
      estMaterialsCents: o.estMaterials,
      estLabourMinutes: o.estHours * 60,
      labourRateCents: 1800,
      labourMinutes: labour.reduce((n, c) => n + (c.minutes ?? 0), 0),
      labourCostCents: labour.reduce((n, c) => n + c.amount, 0),
      otherCostCents: o.costs.filter((c) => c.kind === "other").reduce((n, c) => n + c.amount, 0),
      dueOn: addDay(todayIn(TZ), -o.ago + 21),
      locationId: warehouse?.id ?? null,
      assignedTo: people[5]?.id ?? null,
      startedAt: o.status === "draft" ? null : daysAgo(o.ago),
      createdBy: owner.id,
      createdAt: daysAgo(o.ago + 2),
    })
    .returning()
  if (!j) return
  for (let i = 0; i < o.done; i++)
    await db.insert(jobStageLog).values({
      orgId: org.id,
      jobId: j.id,
      stageIndex: i,
      stage: stages[i] ?? "Stage",
      doneBy: people[5]?.id ?? owner.id,
      doneAt: daysAgo(Math.max(o.ago - (i + 1) * 3, 0)),
    })
  for (const c of o.costs)
    await db.insert(jobCost).values({
      orgId: org.id,
      jobId: j.id,
      kind: c.kind,
      description: c.description,
      minutes: c.minutes ?? null,
      workerId: c.kind === "labour" ? (people[c.by]?.id ?? null) : null,
      unitCostCents: c.kind === "labour" ? 1800 : 0,
      amountCents: c.amount,
      incurredOn: addDay(todayIn(TZ), -c.ago),
      createdBy: people[c.by]?.id ?? owner.id,
      createdAt: daysAgo(c.ago),
    })
  if (o.status === "completed")
    await db
      .update(job)
      .set({
        status: "completed",
        completedAt: daysAgo(1),
        signedOffBy: o.signedOff ?? null,
        signedOffAt: o.signedOff ? daysAgo(1) : null,
      })
      .where(eq(job.id, j.id))
}
await seedJob({
  customer: jobCustomers[0],
  title: "Coffee bar counter fit-out",
  specs: "Walnut-top counter, 3.2 m, with a built-in knock box and cup shelf.",
  status: "completed",
  done: 5,
  pricing: "fixed",
  price: 480_000,
  estMaterials: 140_000,
  estHours: 60,
  ago: 24,
  costs: [
    {
      kind: "labour",
      description: "Design and measuring",
      minutes: 240,
      amount: 7200,
      by: 5,
      ago: 23,
    },
    { kind: "other", description: "Walnut slab and hardware", amount: 152_000, by: 5, ago: 20 },
    {
      kind: "labour",
      description: "Building the counter",
      minutes: 2700,
      amount: 81_000,
      by: 6,
      ago: 15,
    },
    { kind: "labour", description: "Installation", minutes: 480, amount: 14_400, by: 5, ago: 3 },
  ],
  signedOff: jobCustomers[0]?.name ?? "Customer",
})
await seedJob({
  customer: jobCustomers[1],
  title: "Espresso machine overhaul",
  specs: "Two-group machine: descale, new gaskets and group heads, pressure test.",
  status: "in_progress",
  done: 2,
  pricing: "cost_plus",
  price: 0,
  estMaterials: 30_000,
  estHours: 8,
  ago: 6,
  costs: [
    {
      kind: "labour",
      description: "Strip down and descale",
      minutes: 210,
      amount: 6300,
      by: 6,
      ago: 4,
    },
    { kind: "other", description: "Gasket and group head kit", amount: 21_500, by: 6, ago: 3 },
  ],
})
await seedJob({
  customer: jobCustomers[2],
  title: "Pop-up coffee kiosk",
  specs: "Folding kiosk for weekend markets, 2 × 1.2 m, branded panels.",
  status: "draft",
  done: 0,
  pricing: "fixed",
  price: 320_000,
  estMaterials: 110_000,
  estHours: 40,
  ago: 0,
  costs: [],
})
await db.insert(jobSettings).values({ orgId: org.id, nextNumber: jobCount + 1 })

// ---------- Money ledger ----------
// The seed writes records directly, so post their money the way the modules
// would have: till sales and refunds, invoice payments, desk-paid club
// periods, and finished bookings for people (businesses get invoiced).
await db.execute(sql`
  insert into money_entry (org_id, occurred_at, amount_cents, currency, source, ref_type, ref_id, customer_id, memo)
  select org_id, created_at, total_cents, currency, 'pos', 'pos_sale', id, customer_id, number
    from pos_sale where org_id = ${org.id} and total_cents > 0`)
await db.execute(sql`
  insert into money_entry (org_id, occurred_at, amount_cents, currency, source, ref_type, ref_id, customer_id, memo)
  select r.org_id, r.created_at, -r.amount_cents, s.currency, 'pos', 'pos_refund', r.id, s.customer_id, 'Refund on ' || s.number
    from pos_refund r join pos_sale s on s.id = r.sale_id where r.org_id = ${org.id} and r.amount_cents > 0`)
await db.execute(sql`
  insert into money_entry (org_id, occurred_at, amount_cents, currency, source, ref_type, ref_id, customer_id, memo)
  select p.org_id, (p.paid_on::timestamp + interval '10 hours') at time zone ${TZ}, p.amount_cents, i.currency, 'invoice', 'invoice_payment', p.id, i.customer_id, i.number
    from payment p join invoice i on i.id = p.invoice_id where p.org_id = ${org.id}`)
await db.execute(sql`
  insert into money_entry (org_id, occurred_at, amount_cents, currency, source, ref_type, ref_id, customer_id, memo)
  select mp.org_id, mp.created_at, mp.price_cents, mp.currency, 'membership', 'membership_period', mp.id, m.customer_id, 'Club period'
    from membership_period mp join membership m on m.id = mp.membership_id
    where mp.org_id = ${org.id} and mp.paid_via in ('cash', 'card', 'other') and mp.price_cents > 0`)
await db.execute(sql`
  update booking set charged_at = ends_at where org_id = ${org.id} and status = 'completed'`)
await db.execute(sql`
  insert into money_entry (org_id, occurred_at, amount_cents, currency, source, ref_type, ref_id, customer_id, memo)
  select b.org_id, b.ends_at, s.price_cents, s.currency, 'booking', 'booking', b.id, b.customer_id, s.name
    from booking b join booking_service s on s.id = b.service_id
    left join customer c on c.id = b.customer_id
    where b.org_id = ${org.id} and b.status = 'completed' and s.price_cents > 0 and (c.kind is null or c.kind <> 'company')`)
// Money out: approved expenses.
await db.execute(sql`
  insert into money_entry (org_id, occurred_at, amount_cents, currency, source, ref_type, ref_id, memo)
  select org_id, posted_at, -amount_cents, currency, 'expense', 'expense', id, category || ': ' || description
    from expense where org_id = ${org.id} and status = 'approved'`)

console.info(
  `Seeded "${org.name}" with ${people.length} members, ${rows.length} activity entries, ${crmCount} customers, ${taskCount} tasks, ${docs.length} invoices and quotes, ${productCount} products, ${orderSeed.length} orders, ${bookingCount} bookings, ${posSales} till sales over ${posShifts} shifts, ${staffIds.length} employees with ${entries} time entries, ${leaves} leave requests, ${memberCount} memberships with ${visitCount} visits, ${expenseCount} expenses with approval rules, ${poNo} purchase orders from ${supplierSeed.length} suppliers, ${billNo} supplier bills, ${woCount} work orders, and ${jobCount} jobs.`,
)
console.info(`Switch to it from the organization menu as ${ownerEmail}.`)
process.exit(0)
