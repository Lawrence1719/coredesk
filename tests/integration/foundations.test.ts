/**
 * Phase 0 foundations: per-business features, business events (outbox and
 * subscribers), the approvals engine, and money out in the ledger.
 */
import {
  approvalFor,
  approversFor,
  createRule,
  decide,
  inbox,
  listRequests,
  pickRule,
  submitForApproval,
  updateRule,
} from "@templates/approvals"
import { createCustomer, createDeal, moveDeal } from "@templates/crm"
import { db } from "@templates/db"
import {
  approvalDecision,
  approvalRuleStep,
  businessEvent,
  businessEventDelivery,
  moneyEntry,
  orgFeatures,
  salesOrder,
} from "@templates/db/schema"
import {
  clearSubscribers,
  dispatchPending,
  emit,
  MAX_ATTEMPTS,
  retryDelivery,
  subscribe,
} from "@templates/events"
import { cancelExpense, getExpense, settleExpense, submitExpense } from "@templates/expenses"
import { FEATURE_DEFAULTS, getFeatures, mergeFeatures, setFeatures } from "@templates/features"
import { createEmployee, saveDepartment } from "@templates/hr"
import { createDraft, recordPayment, sendInvoice } from "@templates/invoicing"
import { moneyFlow } from "@templates/ledger"
import { orderFromDeal } from "@templates/orders"
import { and, eq, sql } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { addMember, newOrgOwner } from "../setup/client"

type Person = { id: string; name: string; email: string }
const ctxOf = (orgId: string, u: Person) => ({
  orgId,
  user: { id: u.id, name: u.name, email: u.email },
})
const today = () => new Date().toISOString().slice(0, 10)

afterEach(() => clearSubscribers())

async function eventsOf(orgId: string, type?: string) {
  return db
    .select()
    .from(businessEvent)
    .where(and(eq(businessEvent.orgId, orgId), type ? eq(businessEvent.type, type) : undefined))
}

// ---------- Features ----------

describe("business features", () => {
  it("starts from defaults and stores only valid changes", async () => {
    const org = await newOrgOwner("Features")
    const ctx = ctxOf(org.orgId, org)
    expect(await getFeatures(org.orgId)).toEqual(FEATURE_DEFAULTS)

    const next = await setFeatures(ctx, { modules: { pos: false }, approvals: { enabled: false } })
    expect(next.modules.pos).toBe(false)
    expect(next.modules.crm).toBe(true)
    expect(next.approvals).toEqual({ enabled: false, allowSelfApproval: false })

    // A second change keeps the first.
    await setFeatures(ctx, { business: { currency: "PHP", timeZone: "Asia/Manila" } })
    const f = await getFeatures(org.orgId)
    expect(f.modules.pos).toBe(false)
    expect(f.business).toEqual({ currency: "PHP", timeZone: "Asia/Manila" })

    await expect(setFeatures(ctx, { modules: { nope: true } })).rejects.toMatchObject({
      status: 400,
    })
    await expect(setFeatures(ctx, { modules: { pos: "yes" } })).rejects.toMatchObject({
      status: 400,
    })
    await expect(setFeatures(ctx, { business: { timeZone: "Mars/Base" } })).rejects.toMatchObject({
      status: 400,
    })
  })

  it("falls back to defaults for anything malformed in storage", async () => {
    const org = await newOrgOwner("Broken")
    await db.insert(orgFeatures).values({
      orgId: org.orgId,
      settings: {
        modules: { pos: "off", crm: false },
        business: { timeZone: "Nowhere/x" },
        junk: 1,
      },
    })
    const f = await getFeatures(org.orgId)
    expect(f.modules.pos).toBe(true)
    expect(f.modules.crm).toBe(false)
    expect(f.business.timeZone).toBe("UTC")
    expect("junk" in f).toBe(false)
    expect(mergeFeatures(FEATURE_DEFAULTS, null)).toEqual(FEATURE_DEFAULTS)
  })

  it("keeps both switches when two admins save at once", async () => {
    const org = await newOrgOwner("Race")
    const ctx = ctxOf(org.orgId, org)
    await Promise.all([
      setFeatures(ctx, { modules: { pos: false } }),
      setFeatures(ctx, { modules: { hr: false } }),
    ])
    const f = await getFeatures(org.orgId)
    expect(f.modules.pos).toBe(false)
    expect(f.modules.hr).toBe(false)
  })
})

// ---------- Events ----------

describe("business events", () => {
  it("exists only if the change committed", async () => {
    const org = await newOrgOwner("Outbox")
    await db
      .transaction(async (tx) => {
        await emit(tx, {
          orgId: org.orgId,
          type: "stock.low",
          payload: { productId: crypto.randomUUID(), onHand: 0, reorderPoint: 1 },
        })
        throw new Error("rollback")
      })
      .catch(() => {})
    expect(await eventsOf(org.orgId)).toHaveLength(0)
  })

  it("runs each subscriber once per event, even with dispatchers racing", async () => {
    const org = await newOrgOwner("Dispatch")
    const seen: string[] = []
    subscribe("test.counter", "stock.low", async (e) => {
      await new Promise((r) => setTimeout(r, 20))
      seen.push(e.id)
    })
    const id = await emit(db, {
      orgId: org.orgId,
      type: "stock.low",
      payload: { productId: crypto.randomUUID(), onHand: 0, reorderPoint: 1 },
    })
    await Promise.all([
      dispatchPending({ orgId: org.orgId }),
      dispatchPending({ orgId: org.orgId }),
      dispatchPending({ orgId: org.orgId }),
    ])
    await dispatchPending({ orgId: org.orgId })
    expect(seen).toEqual([id])
    const [d] = await db
      .select()
      .from(businessEventDelivery)
      .where(eq(businessEventDelivery.eventId, id as string))
    expect(d).toMatchObject({ status: "done", attempts: 1, subscriber: "test.counter" })
  })

  it("retries a failing subscriber with backoff, then gives up and can be retried by hand", async () => {
    const org = await newOrgOwner("Retry")
    let calls = 0
    subscribe("test.flaky", "stock.low", async () => {
      calls++
      throw new Error("supplier API down")
    })
    const id = (await emit(db, {
      orgId: org.orgId,
      type: "stock.low",
      payload: { productId: crypto.randomUUID(), onHand: 0, reorderPoint: 1 },
    })) as string
    const where = and(
      eq(businessEventDelivery.eventId, id),
      eq(businessEventDelivery.subscriber, "test.flaky"),
    )
    expect(await dispatchPending({ orgId: org.orgId })).toEqual({ done: 0, failed: 1 })
    // Not due yet: nothing runs.
    await dispatchPending({ orgId: org.orgId })
    expect(calls).toBe(1)
    let [d] = await db.select().from(businessEventDelivery).where(where)
    expect(d?.status).toBe("failed")
    expect(d?.lastError).toBe("supplier API down")
    expect(d?.nextAttemptAt?.getTime()).toBeGreaterThan(Date.now())

    // Make every retry due at once, until it gives up.
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      await db
        .update(businessEventDelivery)
        .set({ nextAttemptAt: sql`now() - interval '1 second'` })
        .where(where)
      await dispatchPending({ orgId: org.orgId })
    }
    expect(calls).toBe(MAX_ATTEMPTS)
    ;[d] = await db.select().from(businessEventDelivery).where(where)
    expect(d).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, nextAttemptAt: null })
    await dispatchPending({ orgId: org.orgId })
    expect(calls).toBe(MAX_ATTEMPTS)

    // By hand, from the event log.
    expect(await retryDelivery(crypto.randomUUID(), id, "test.flaky")).toBe(false)
    expect(await retryDelivery(org.orgId, id, "test.flaky")).toBe(true)
    await dispatchPending({ orgId: org.orgId })
    expect(calls).toBe(MAX_ATTEMPTS + 1)
  })

  it("can't be edited or deleted", async () => {
    const org = await newOrgOwner("Immutable")
    const id = (await emit(db, {
      orgId: org.orgId,
      type: "stock.low",
      payload: { productId: crypto.randomUUID(), onHand: 0, reorderPoint: 1 },
    })) as string
    await expect(
      db.update(businessEvent).set({ type: "deal.won" }).where(eq(businessEvent.id, id)),
    ).rejects.toThrow()
    await expect(db.delete(businessEvent).where(eq(businessEvent.id, id))).rejects.toThrow()
  })

  it("is announced by the modules", async () => {
    const org = await newOrgOwner("Announce")
    const ctx = ctxOf(org.orgId, org)
    const c = await createCustomer(ctx, { kind: "company", name: "Bluebay", status: "active" })
    const d = await createDeal(ctx, c.id, {
      title: "Beans",
      value: "480",
      currency: "USD",
      stage: "proposal",
    })
    await moveDeal(ctx, d.id, "won")
    await moveDeal(ctx, d.id, "won") // no change, no second event
    expect(await eventsOf(org.orgId, "deal.won")).toHaveLength(1)

    const inv = await createDraft(ctx, "invoice", {
      customerId: c.id,
      issueDate: today(),
      dueOn: today(),
      currency: "USD",
      lines: [{ description: "Beans", quantity: "1", unitPrice: "100", taxRate: "0" }],
    })
    await sendInvoice(ctx, inv.id)
    await recordPayment(ctx, inv.id, { amount: "40", method: "cash", paidOn: today() })
    expect(await eventsOf(org.orgId, "invoice.paid")).toHaveLength(0)
    await recordPayment(ctx, inv.id, { amount: "60", method: "cash", paidOn: today() })
    const paid = await eventsOf(org.orgId, "invoice.paid")
    expect(paid).toHaveLength(1)
    expect(paid[0]?.payload).toMatchObject({ invoiceId: inv.id, totalCents: 10000 })
  })
})

// ---------- Deal → order through an event ----------

describe("won deals become orders through an event", () => {
  it("creates one order per won deal when the business wants it", async () => {
    const org = await newOrgOwner("Pipeline")
    const ctx = ctxOf(org.orgId, org)
    subscribe("orders.from-won-deal", "deal.won", async (e) => {
      const f = await getFeatures(e.orgId)
      if (!f.automation.wonDealCreatesOrder) return
      await orderFromDeal(ctx, e.payload.dealId)
    })
    const c = await createCustomer(ctx, { kind: "company", name: "Bluebay", status: "active" })
    const d1 = await createDeal(ctx, c.id, {
      title: "One",
      value: "100",
      currency: "USD",
      stage: "proposal",
    })
    await moveDeal(ctx, d1.id, "won")
    await dispatchPending({ orgId: org.orgId })
    await dispatchPending({ orgId: org.orgId })
    const orders = await db.select().from(salesOrder).where(eq(salesOrder.orgId, org.orgId))
    expect(orders.map((o) => o.dealId)).toEqual([d1.id])

    await setFeatures(ctx, { automation: { wonDealCreatesOrder: false } })
    const d2 = await createDeal(ctx, c.id, {
      title: "Two",
      value: "100",
      currency: "USD",
      stage: "proposal",
    })
    await moveDeal(ctx, d2.id, "won")
    await dispatchPending({ orgId: org.orgId })
    expect(await db.select().from(salesOrder).where(eq(salesOrder.orgId, org.orgId))).toHaveLength(
      1,
    )
  })
})

// ---------- Approvals ----------

async function team() {
  const org = await newOrgOwner("Approvals")
  const admin = await addMember(org, "admin")
  const staff = await addMember(org, "member")
  const lead = await addMember(org, "member")
  const owner = ctxOf(org.orgId, org)
  return {
    org,
    owner,
    admin: ctxOf(org.orgId, admin),
    staff: ctxOf(org.orgId, staff),
    lead: ctxOf(org.orgId, lead),
  }
}

const expenseDoc = (amountCents: number, extra: Record<string, unknown> = {}) => ({
  docType: "expense" as const,
  docId: crypto.randomUUID(),
  title: "Taxi",
  link: "/expenses",
  amountCents,
  currency: "USD",
  ...extra,
})

describe("approvals", () => {
  it("approves straight away with no matching rule or with approvals off", async () => {
    const t = await team()
    expect(await submitForApproval(t.staff, expenseDoc(5000))).toMatchObject({
      status: "approved",
      reason: "no_rule",
    })
    await createRule(t.owner, {
      docType: "expense",
      name: "Over 100",
      minAmount: "100",
      currency: "USD",
      steps: [{ approverType: "role", approverRole: "admin" }],
    })
    expect((await submitForApproval(t.staff, expenseDoc(9999))).status).toBe("approved")
    expect((await submitForApproval(t.staff, expenseDoc(10000))).status).toBe("pending")
    // Another currency doesn't match an amount rule.
    expect((await submitForApproval(t.staff, expenseDoc(50000, { currency: "EUR" }))).status).toBe(
      "approved",
    )
    await setFeatures(t.owner, { approvals: { enabled: false } })
    expect(await submitForApproval(t.staff, expenseDoc(50000))).toMatchObject({
      status: "approved",
      reason: "approvals_off",
    })
  })

  it("walks multiple steps in order and tells the requester at the end", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Big spend",
      minAmount: "1000",
      currency: "USD",
      steps: [
        { approverType: "user", approverUserId: t.lead.user.id },
        { approverType: "role", approverRole: "owner" },
      ],
    })
    const doc = expenseDoc(250000)
    const r = await submitForApproval(t.staff, doc)
    if (r.status !== "pending") throw new Error("expected pending")

    // Step 1 is the lead's, not the owner's.
    expect((await inbox(t.lead)).map((x) => x.id)).toEqual([r.requestId])
    expect(await inbox(t.owner)).toHaveLength(0)
    await expect(decide(t.owner, r.requestId, { approved: true })).rejects.toMatchObject({
      status: 403,
    })
    const s1 = await decide(t.lead, r.requestId, { approved: true })
    expect(s1).toMatchObject({ status: "pending", currentStep: 1 })
    expect(await inbox(t.lead)).toHaveLength(0)
    // Admins aren't owners.
    await expect(decide(t.admin, r.requestId, { approved: true })).rejects.toMatchObject({
      status: 403,
    })
    const s2 = await decide(t.owner, r.requestId, { approved: true, note: "OK" })
    expect(s2).toMatchObject({ status: "approved" })
    await expect(decide(t.owner, r.requestId, { approved: true })).rejects.toMatchObject({
      status: 409,
    })

    const decided = await eventsOf(t.org.orgId, "approval.decided")
    expect(decided.map((e) => e.payload)).toEqual([
      { requestId: r.requestId, docType: "expense", docId: doc.docId, approved: true },
    ])
    const view = await approvalFor(t.org.orgId, "expense", doc.docId)
    expect(view?.stepLabels).toEqual(["A specific person", "Owner"])
    expect(view?.decisions.map((d) => d.approved)).toEqual([true, true])
  })

  it("needs a reason to reject, and a rejection ends it", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Any",
      steps: [
        { approverType: "role", approverRole: "admin" },
        { approverType: "role", approverRole: "owner" },
      ],
    })
    const r = await submitForApproval(t.staff, expenseDoc(100))
    if (r.status !== "pending") throw new Error("expected pending")
    await expect(decide(t.admin, r.requestId, { approved: false })).rejects.toMatchObject({
      status: 400,
    })
    expect(
      await decide(t.admin, r.requestId, { approved: false, note: "No receipt" }),
    ).toMatchObject({ status: "rejected" })
  })

  it("lets only one of two approvers clicking at once decide a step", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Admins",
      steps: [{ approverType: "role", approverRole: "admin" }],
    })
    const r = await submitForApproval(t.staff, expenseDoc(100))
    if (r.status !== "pending") throw new Error("expected pending")
    const results = await Promise.allSettled([
      decide(t.admin, r.requestId, { approved: true }),
      decide(t.owner, r.requestId, { approved: false, note: "No" }),
    ])
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1)
    const decisions = await db
      .select()
      .from(approvalDecision)
      .where(eq(approvalDecision.requestId, r.requestId))
    expect(decisions).toHaveLength(1)
    // And decisions are final.
    await expect(
      db
        .update(approvalDecision)
        .set({ approved: false })
        .where(eq(approvalDecision.requestId, r.requestId)),
    ).rejects.toThrow()
  })

  it("hides requests and blocks decisions while the owning module is off", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Review",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    const r = await submitForApproval(t.staff, expenseDoc(500))
    if (r.status !== "pending") throw new Error("expected pending")
    await setFeatures(t.owner, { modules: { expenses: false } })
    expect(await inbox(t.owner)).toEqual([])
    expect(await listRequests(t.owner.orgId)).toEqual([])
    await expect(decide(t.owner, r.requestId, { approved: true })).rejects.toMatchObject({
      status: 409,
    })
    await setFeatures(t.owner, { modules: { expenses: true } })
    expect((await decide(t.owner, r.requestId, { approved: true })).status).toBe("approved")
  })

  it("does not turn a matched rule with missing steps into a direct approval", async () => {
    const t = await team()
    const rule = await createRule(t.owner, {
      docType: "expense",
      name: "Review",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    await db.delete(approvalRuleStep).where(eq(approvalRuleStep.ruleId, rule.id))
    await expect(submitForApproval(t.staff, expenseDoc(100))).rejects.toMatchObject({ status: 409 })
  })

  it("keeps a sole owner's own request pending until an eligible reviewer exists", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Owner",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    const r = await submitForApproval(t.owner, expenseDoc(100))
    if (r.status !== "pending") throw new Error("expected pending")
    expect(await inbox(t.owner)).toEqual([])
    await expect(decide(t.owner, r.requestId, { approved: true })).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      db.insert(approvalDecision).values({
        orgId: t.owner.orgId,
        requestId: r.requestId,
        step: 0,
        deciderId: t.owner.user.id,
        approved: true,
      }),
    ).rejects.toMatchObject({ cause: { code: "23514", message: "Self-approval is disabled." } })
    await setFeatures(t.owner, { approvals: { allowSelfApproval: true } })
    expect((await decide(t.owner, r.requestId, { approved: true })).status).toBe("approved")
  })

  it("never lets people approve their own request, unless the business allows it", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Admins",
      steps: [{ approverType: "role", approverRole: "admin" }],
    })
    const r = await submitForApproval(t.admin, expenseDoc(100))
    if (r.status !== "pending") throw new Error("expected pending")
    await expect(decide(t.admin, r.requestId, { approved: true })).rejects.toMatchObject({
      status: 403,
      message: "You can't approve your own request.",
    })
    await setFeatures(t.owner, { approvals: { allowSelfApproval: true } })
    expect((await decide(t.admin, r.requestId, { approved: true })).status).toBe("approved")
  })

  it("routes to the manager and department head, and falls back to owners", async () => {
    const t = await team()
    const hrCtx = t.owner
    const lead = await createEmployee(hrCtx, {
      name: "Lead",
      employmentType: "full_time",
      startDate: "2026-01-01",
      userId: t.lead.user.id,
    })
    const ops = await saveDepartment(hrCtx, null, { name: "Ops", headEmployeeId: lead.id })
    await createEmployee(hrCtx, {
      name: "Staff",
      employmentType: "full_time",
      startDate: "2026-01-01",
      userId: t.staff.user.id,
      managerId: lead.id,
      departmentId: ops.id,
    })
    // Renaming keeps the head.
    await saveDepartment(hrCtx, ops.id, { name: "Operations" })

    const req = (
      steps: { approverType: "manager" | "department_head" }[],
      requesterId: string,
    ) => ({
      requesterId,
      departmentId: null,
      currentStep: 0,
      steps: steps.map((s) => ({ ...s, approverRole: null, approverUserId: null })),
    })
    expect(
      await approversFor(t.org.orgId, req([{ approverType: "manager" }], t.staff.user.id)),
    ).toEqual([t.lead.user.id])
    expect(
      await approversFor(t.org.orgId, req([{ approverType: "department_head" }], t.staff.user.id)),
    ).toEqual([t.lead.user.id])
    // The admin has no employee record, so no manager: the owner decides.
    expect(
      await approversFor(t.org.orgId, req([{ approverType: "manager" }], t.admin.user.id)),
    ).toEqual([t.org.id])
  })

  it("uses the most specific rule, and in-flight requests keep their steps", async () => {
    const t = await team()
    const base = { docType: "expense" as const, currency: "USD" as const }
    const general = await createRule(t.owner, {
      ...base,
      name: "Everything",
      steps: [{ approverType: "role", approverRole: "admin" }],
    })
    await createRule(t.owner, {
      ...base,
      name: "Equipment",
      category: "Equipment",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    const r1 = await submitForApproval(t.staff, expenseDoc(100, { category: "equipment" }))
    const r2 = await submitForApproval(t.staff, expenseDoc(100, { category: "travel" }))
    if (r1.status !== "pending" || r2.status !== "pending") throw new Error("expected pending")
    expect((await inbox(t.admin)).map((x) => x.id)).toEqual([r2.requestId])

    // Changing the general rule to owners doesn't move r2 away from admins.
    await updateRule(t.owner, general.id, {
      ...base,
      name: "Everything",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    expect((await inbox(t.admin)).map((x) => x.id)).toEqual([r2.requestId])

    const at = new Date()
    const rule = (o: object) => ({
      id: crypto.randomUUID(),
      docType: "expense",
      active: true,
      minAmountCents: null,
      currency: null,
      departmentId: null,
      category: null,
      createdAt: at,
      ...o,
    })
    const s = { docType: "expense" as const, amountCents: 500000, currency: "USD" }
    const small = rule({ minAmountCents: 1000, currency: "USD", stage: "proposal" })
    const big = rule({ minAmountCents: 100000, currency: "USD", stage: "proposal" })
    expect(pickRule([small, big], s)).toBe(big)
    const dept = rule({ departmentId: "d1" })
    expect(pickRule([big, dept], { ...s, departmentId: "d1" })).toBe(dept)
    expect(pickRule([rule({ active: false })], s)).toBeNull()
  })

  it("refuses a second open request for the same document", async () => {
    const t = await team()
    await createRule(t.owner, {
      docType: "expense",
      name: "Any",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    const doc = expenseDoc(100)
    await submitForApproval(t.staff, doc)
    await expect(submitForApproval(t.staff, doc)).rejects.toMatchObject({ status: 409 })
  })

  it("checks rules: steps, roles and people from the organization", async () => {
    const t = await team()
    const other = await newOrgOwner("Other")
    await expect(
      createRule(t.owner, { docType: "expense", name: "Empty", steps: [] }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      createRule(t.owner, {
        docType: "expense",
        name: "Stranger",
        steps: [{ approverType: "user", approverUserId: other.id }],
      }),
    ).rejects.toMatchObject({
      status: 400,
      fieldErrors: { "steps.0.approverUserId": expect.any(String) },
    })
    await expect(
      createRule(t.owner, { docType: "expense", name: "Role", steps: [{ approverType: "role" }] }),
    ).rejects.toMatchObject({ status: 400 })
  })
})

// ---------- Expenses and money out ----------

describe("expenses and money out", () => {
  it("posts approved expenses as money out, and shows profit", async () => {
    const t = await team()
    subscribe("expenses.settle", "approval.decided", async (e) => {
      if (e.payload.docType === "expense")
        await settleExpense(
          e.orgId,
          e.payload.docId,
          e.payload.approved,
          e.actorId,
          e.payload.requestId,
        )
    })
    const base = {
      spentOn: today(),
      currency: "USD",
      paidVia: "card",
    }
    // No rule: approved and posted at once.
    const small = await submitExpense(t.staff, {
      ...base,
      amount: "25",
      category: "Meals",
      description: "Team lunch",
    })
    expect(small.expense).toMatchObject({ status: "approved", category: "meals" })
    expect(small.expense.postedAt).not.toBeNull()

    await createRule(t.owner, {
      docType: "expense",
      name: "Equipment",
      category: "equipment",
      steps: [{ approverType: "role", approverRole: "owner" }],
    })
    const big = await submitExpense(t.staff, {
      ...base,
      amount: "1,200",
      category: "equipment",
      description: "Espresso grinder",
    })
    expect(big.approval.status).toBe("pending")
    expect(big.expense.status).toBe("submitted")
    if (big.approval.status !== "pending") throw new Error("expected pending")
    // Neither a fabricated outcome nor another request's delivery can post this expense.
    expect(
      await settleExpense(
        t.org.orgId,
        big.expense.id,
        true,
        t.owner.user.id,
        big.approval.requestId,
      ),
    ).toBeNull()
    await decide(t.owner, big.approval.requestId, { approved: true })
    expect(
      await settleExpense(t.org.orgId, big.expense.id, true, t.owner.user.id, crypto.randomUUID()),
    ).toBeNull()
    expect(
      await settleExpense(
        t.org.orgId,
        big.expense.id,
        false,
        t.owner.user.id,
        big.approval.requestId,
      ),
    ).toBeNull()
    expect((await getExpense(t.org.orgId, big.expense.id))?.expense.status).toBe("submitted")
    await dispatchPending({ orgId: t.org.orgId })
    await dispatchPending({ orgId: t.org.orgId })
    expect((await getExpense(t.org.orgId, big.expense.id))?.expense.status).toBe("approved")

    // Rejected and withdrawn ones never touch the ledger.
    const no = await submitExpense(t.staff, {
      ...base,
      amount: "900",
      category: "equipment",
      description: "TV",
    })
    if (no.approval.status !== "pending") throw new Error("expected pending")
    await decide(t.owner, no.approval.requestId, { approved: false, note: "Not needed" })
    await dispatchPending({ orgId: t.org.orgId })
    expect((await getExpense(t.org.orgId, no.expense.id))?.expense.status).toBe("rejected")
    const gone = await submitExpense(t.staff, {
      ...base,
      amount: "50",
      category: "equipment",
      description: "Cable",
    })
    await expect(
      cancelExpense(t.lead, gone.expense.id, { canManage: false }),
    ).rejects.toMatchObject({
      status: 403,
    })
    await cancelExpense(t.staff, gone.expense.id, { canManage: false })
    expect((await approvalFor(t.org.orgId, "expense", gone.expense.id))?.status).toBe("cancelled")

    const out = await db
      .select({ amount: moneyEntry.amountCents })
      .from(moneyEntry)
      .where(and(eq(moneyEntry.orgId, t.org.orgId), eq(moneyEntry.source, "expense")))
    expect(out.map((o) => o.amount).sort((a, b) => a - b)).toEqual([-120000, -2500])

    // Money in from an invoice, then the flow: in, out, net.
    const c = await createCustomer(t.owner, { kind: "company", name: "Bluebay", status: "active" })
    const inv = await createDraft(t.owner, "invoice", {
      customerId: c.id,
      issueDate: today(),
      dueOn: today(),
      currency: "USD",
      lines: [{ description: "Catering", quantity: "1", unitPrice: "2000", taxRate: "0" }],
    })
    await sendInvoice(t.owner, inv.id)
    await recordPayment(t.owner, inv.id, { amount: "2000", method: "cash", paidOn: today() })
    const [usd] = await moneyFlow(t.org.orgId, { days: 7 })
    expect(usd?.totals).toEqual({ inCents: 200000, outCents: 122500, netCents: 77500 })
    expect(usd?.days.at(-1)?.bySource.expense).toBe(-122500)
    const [invoices] = await moneyFlow(t.org.orgId, { days: 7, sources: ["invoice"] })
    expect(invoices?.totals).toEqual({ inCents: 200000, outCents: 0, netCents: 200000 })
    expect(await moneyFlow(t.org.orgId, { sources: [] })).toEqual([])
  })

  it("validates expenses", async () => {
    const t = await team()
    await expect(
      submitExpense(t.staff, {
        spentOn: today(),
        amount: "0",
        currency: "USD",
        paidVia: "cash",
        category: "x",
        description: "y",
      }),
    ).rejects.toMatchObject({ status: 400, fieldErrors: { amount: expect.any(String) } })
    await expect(
      submitExpense(t.staff, {
        spentOn: today(),
        amount: "5",
        currency: "USD",
        paidVia: "cash",
        category: "x",
        description: "y",
        departmentId: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 400, fieldErrors: { departmentId: expect.any(String) } })
  })
})
