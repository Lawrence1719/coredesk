import "server-only"

import { isDeepStrictEqual } from "node:util"
import { db } from "@templates/db"
import {
  type ApprovalRequest,
  type ApprovalStepSnapshot,
  approvalDecision,
  approvalRequest,
  approvalRule,
  approvalRuleStep,
  employee,
  hrDepartment,
  member,
  user,
} from "@templates/db/schema"
import { reviewFilter } from "@templates/db/scope"
import { emit } from "@templates/events"
import { getFeatures, type ModuleKey } from "@templates/features"
import { notify } from "@templates/notifications"
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import { z } from "zod"

import {
  APPROVAL_DOC_TYPES,
  APPROVER_LABELS,
  type ApprovalSubject,
  DOC_TYPE_LABELS,
  fieldErrors,
  formatMoney,
  pickRule,
  ruleInputSchema,
} from "./definitions"

export * from "./definitions"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Db = Tx | typeof db

export type ApprovalsContext = { orgId: string; user: { id: string; name?: string } }

export class ApprovalError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

const isUuid = (s: string) => z.uuid().safeParse(s).success
const notFound = () => new ApprovalError("Not found", 404)

const documentModule: Record<ApprovalSubject["docType"], ModuleKey> = {
  expense: "expenses",
  purchase_requisition: "purchasing",
  purchase_order: "purchasing",
  supplier_bill: "payables",
  discount: "pos",
  pos_refund: "pos",
  stock_variance: "inventory",
  production_time: "production",
  production_release: "production",
}

export async function enabledDocuments(orgId: string) {
  const { modules } = await getFeatures(orgId)
  return APPROVAL_DOC_TYPES.filter((type) => modules[documentModule[type]])
}

async function requireDocumentModule(t: Db, orgId: string, type: ApprovalSubject["docType"]) {
  if (!(await getFeatures(orgId, t)).modules[documentModule[type]])
    throw new ApprovalError("The module for this request is disabled.", 409)
}

// ---------- Rules ----------

export async function listRules(orgId: string) {
  const [rules, steps] = await Promise.all([
    db
      .select()
      .from(approvalRule)
      .where(eq(approvalRule.orgId, orgId))
      .orderBy(asc(approvalRule.docType), asc(approvalRule.createdAt)),
    db
      .select()
      .from(approvalRuleStep)
      .where(eq(approvalRuleStep.orgId, orgId))
      .orderBy(asc(approvalRuleStep.position)),
  ])
  return rules.map((r) => ({ ...r, steps: steps.filter((s) => s.ruleId === r.id) }))
}

async function checkRuleRefs(t: Db, orgId: string, data: z.output<typeof ruleInputSchema>) {
  if (data.docType === "pos_refund" || data.docType === "stock_variance") {
    if (data.departmentId || data.category)
      throw new ApprovalError(
        "Refund and count rules use the amount, not a department or category.",
        400,
      )
    if (data.steps.some((step) => step.approverType !== "role" && step.approverType !== "user"))
      throw new ApprovalError(
        "Choose an owner, administrator or named reviewer for this rule.",
        400,
      )
  } else if (data.steps.some((s) => s.approverRole === "assigned"))
    throw new ApprovalError("Site reviewers are only available for refunds and stock counts.", 400)
  if (data.departmentId) {
    const [d] = await t
      .select({ id: hrDepartment.id })
      .from(hrDepartment)
      .where(and(eq(hrDepartment.id, data.departmentId), eq(hrDepartment.orgId, orgId)))
    if (!d)
      throw new ApprovalError("Please fix the highlighted fields.", 400, {
        departmentId: "Unknown department",
      })
  }
  const userIds = data.steps.map((s) => s.approverUserId).filter((x): x is string => !!x)
  if (userIds.length) {
    const found = await t
      .select({ userId: member.userId })
      .from(member)
      .where(and(eq(member.organizationId, orgId), inArray(member.userId, userIds)))
    const ok = new Set(found.map((f) => f.userId))
    const bad = data.steps.findIndex((s) => s.approverUserId && !ok.has(s.approverUserId))
    if (bad >= 0)
      throw new ApprovalError("Please fix the highlighted fields.", 400, {
        [`steps.${bad}.approverUserId`]: "Choose someone in your organization",
      })
  }
}

function parseRule(input: unknown) {
  const r = ruleInputSchema.safeParse(input)
  if (!r.success)
    throw new ApprovalError("Please fix the highlighted fields.", 400, fieldErrors(r.error))
  return r.data
}

async function writeSteps(
  tx: Tx,
  orgId: string,
  ruleId: string,
  data: z.output<typeof ruleInputSchema>,
) {
  await tx
    .delete(approvalRuleStep)
    .where(and(eq(approvalRuleStep.ruleId, ruleId), eq(approvalRuleStep.orgId, orgId)))
  await tx
    .insert(approvalRuleStep)
    .values(data.steps.map((s, position) => ({ orgId, ruleId, position, ...s })))
}

export async function createRule(ctx: ApprovalsContext, input: unknown) {
  const data = parseRule(input)
  return db.transaction(async (tx) => {
    await checkRuleRefs(tx, ctx.orgId, data)
    const [rule] = await tx
      .insert(approvalRule)
      .values({
        orgId: ctx.orgId,
        docType: data.docType,
        name: data.name,
        minAmountCents: data.minAmount,
        currency: data.currency,
        departmentId: data.departmentId,
        category: data.category,
        active: data.active,
      })
      .returning()
    if (!rule) throw new Error("insert failed")
    await writeSteps(tx, ctx.orgId, rule.id, data)
    return rule
  })
}

/** Changes a rule. Requests already waiting keep the steps they were submitted with. */
export async function updateRule(ctx: ApprovalsContext, id: string, input: unknown) {
  if (!isUuid(id)) throw notFound()
  const data = parseRule(input)
  return db.transaction(async (tx) => {
    await checkRuleRefs(tx, ctx.orgId, data)
    const [rule] = await tx
      .update(approvalRule)
      .set({
        docType: data.docType,
        name: data.name,
        minAmountCents: data.minAmount,
        currency: data.currency,
        departmentId: data.departmentId,
        category: data.category,
        active: data.active,
      })
      .where(and(eq(approvalRule.id, id), eq(approvalRule.orgId, ctx.orgId)))
      .returning()
    if (!rule) throw notFound()
    await writeSteps(tx, ctx.orgId, id, data)
    return rule
  })
}

export async function deleteRule(ctx: ApprovalsContext, id: string) {
  if (!isUuid(id)) throw notFound()
  const rows = await db
    .delete(approvalRule)
    .where(and(eq(approvalRule.id, id), eq(approvalRule.orgId, ctx.orgId)))
    .returning({ id: approvalRule.id })
  if (!rows.length) throw notFound()
}

// ---------- Submitting ----------

export type SubmitResult =
  | { status: "approved"; requestId: null; reason: "approvals_off" | "no_rule" }
  | { status: "pending"; requestId: string }

/**
 * Asks for approval of a document. Pass `t` to make the request part of the
 * transaction that creates or updates the document.
 *
 * Approved straight away when approvals are off for the business or no rule
 * matches. Otherwise a pending request is created with the rule's steps
 * copied onto it; the document waits for `approval.decided`.
 */
export async function submitForApproval(
  ctx: ApprovalsContext,
  subject: ApprovalSubject,
  t: Db = db,
): Promise<SubmitResult> {
  if (
    (subject.docType === "stock_variance" || subject.docType === "pos_refund") &&
    !subject.retailPayload
  )
    throw new ApprovalError("Missing review details.", 400)
  if (!Number.isInteger(subject.amountCents) || subject.amountCents < 0)
    throw new ApprovalError("Amounts are whole cents.", 400)
  const features = await getFeatures(ctx.orgId, t)
  if (!features.modules[documentModule[subject.docType]])
    throw new ApprovalError("The module for this request is disabled.", 409)
  if (!features.approvals.enabled)
    return { status: "approved", requestId: null, reason: "approvals_off" }

  const rules = await t
    .select()
    .from(approvalRule)
    .where(
      and(
        eq(approvalRule.orgId, ctx.orgId),
        eq(approvalRule.docType, subject.docType),
        eq(approvalRule.active, true),
      ),
    )
  const rule = pickRule(rules, subject)
  if (!rule) return { status: "approved", requestId: null, reason: "no_rule" }

  const steps: ApprovalStepSnapshot[] = (
    await t
      .select()
      .from(approvalRuleStep)
      .where(and(eq(approvalRuleStep.ruleId, rule.id), eq(approvalRuleStep.orgId, ctx.orgId)))
      .orderBy(asc(approvalRuleStep.position))
  ).map((s) => ({
    approverType: s.approverType,
    approverRole: s.approverRole,
    approverUserId: s.approverUserId,
  }))
  if (!steps.length)
    throw new ApprovalError(
      "This approval rule has no review steps. Ask an administrator to fix it.",
      409,
    )

  try {
    const [req] = await t
      .insert(approvalRequest)
      .values({
        orgId: ctx.orgId,
        docType: subject.docType,
        docId: subject.docId,
        title: subject.title.slice(0, 200),
        link:
          subject.link.startsWith("/") && !subject.link.startsWith("//")
            ? subject.link
            : "/approvals",
        amountCents: subject.amountCents,
        currency: subject.currency,
        departmentId: subject.departmentId ?? null,
        category: subject.category?.toLowerCase() ?? null,
        requesterId: ctx.user.id,
        ruleId: rule.id,
        retailPayload: subject.retailPayload,
        steps,
      })
      .returning({ id: approvalRequest.id })
    if (!req) throw new Error("insert failed")
    await emit(t, {
      orgId: ctx.orgId,
      type: "approval.requested",
      payload: { requestId: req.id, docType: subject.docType, docId: subject.docId },
      ref: { type: "approval_request", id: req.id },
      actorId: ctx.user.id,
    })
    return { status: "pending", requestId: req.id }
  } catch (e) {
    if (
      (e as { code?: string }).code === "23505" ||
      (e as { cause?: { code?: string } }).cause?.code === "23505"
    )
      throw new ApprovalError("This is already waiting for approval.", 409)
    throw e
  }
}

/** Withdraws a waiting request (the document was edited or deleted). */
export async function cancelApproval(
  orgId: string,
  docType: ApprovalSubject["docType"],
  docId: string,
  t: Db = db,
) {
  const rows = await t
    .update(approvalRequest)
    .set({ status: "cancelled", decidedAt: new Date() })
    .where(
      and(
        eq(approvalRequest.orgId, orgId),
        eq(approvalRequest.docType, docType),
        eq(approvalRequest.docId, docId),
        eq(approvalRequest.status, "pending"),
      ),
    )
    .returning({ id: approvalRequest.id })
  return rows.length > 0
}

// ---------- Who can approve ----------

// Better Auth stores multiple roles as a comma-separated list. Match complete names.
function hasRole(role: "admin" | "owner") {
  return sql`${role} = ANY(string_to_array(replace(${member.role}, ', ', ','), ','))`
}

async function owners(t: Db, orgId: string) {
  const rows = await t
    .select({ userId: member.userId })
    .from(member)
    .where(and(eq(member.organizationId, orgId), hasRole("owner")))
  return rows.map((r) => r.userId)
}

async function employeeOf(t: Db, orgId: string, userId: string | null) {
  if (!userId) return null
  const [e] = await t
    .select({ id: employee.id, managerId: employee.managerId, departmentId: employee.departmentId })
    .from(employee)
    .where(and(eq(employee.orgId, orgId), eq(employee.userId, userId)))
  return e ?? null
}

async function userOfEmployee(t: Db, orgId: string, employeeId: string | null) {
  if (!employeeId) return null
  const [e] = await t
    .select({ userId: employee.userId, status: employee.status })
    .from(employee)
    .where(and(eq(employee.orgId, orgId), eq(employee.id, employeeId)))
  return e && e.status !== "left" ? e.userId : null
}

/** Everyone who may decide this step, before the self-approval rule. */
async function resolveStep(
  t: Db,
  orgId: string,
  req: Pick<ApprovalRequest, "requesterId" | "departmentId">,
  step: ApprovalStepSnapshot,
): Promise<string[]> {
  switch (step.approverType) {
    case "role": {
      const roles =
        step.approverRole === "admin"
          ? sql`(${hasRole("admin")} OR ${hasRole("owner")})`
          : hasRole("owner")
      const rows = await t
        .select({ userId: member.userId })
        .from(member)
        .where(and(eq(member.organizationId, orgId), roles))
      return rows.map((r) => r.userId)
    }
    case "user": {
      if (!step.approverUserId) return []
      const [m] = await t
        .select({ userId: member.userId })
        .from(member)
        .where(and(eq(member.organizationId, orgId), eq(member.userId, step.approverUserId)))
      return m ? [m.userId] : []
    }
    case "manager": {
      const me = await employeeOf(t, orgId, req.requesterId)
      const u = await userOfEmployee(t, orgId, me?.managerId ?? null)
      return u ? [u] : []
    }
    case "department_head": {
      const deptId = req.departmentId ?? (await employeeOf(t, orgId, req.requesterId))?.departmentId
      if (!deptId) return []
      const [d] = await t
        .select({ head: hrDepartment.headEmployeeId })
        .from(hrDepartment)
        .where(and(eq(hrDepartment.orgId, orgId), eq(hrDepartment.id, deptId)))
      const u = await userOfEmployee(t, orgId, d?.head ?? null)
      return u ? [u] : []
    }
  }
}

/**
 * Who may decide the current step. When nobody fits (no manager on record,
 * the department has no head, the person left), try the owners. If only the
 * requester remains and self-approval is off, the request stays pending.
 */
export async function approversFor(
  orgId: string,
  req: Pick<ApprovalRequest, "requesterId" | "departmentId" | "steps" | "currentStep"> &
    Partial<Pick<ApprovalRequest, "docType" | "retailPayload" | "docId">>,
  t: Db = db,
): Promise<string[]> {
  if (req.docType === "production_time") {
    if (!req.docId || !req.requesterId) return []
    const rows = await t.execute<{ id: string }>(
      sql`select id from production_effort_reviewers(${orgId},${req.docId},${req.requesterId})`,
    )
    return rows.map((r) => r.id)
  }
  if (req.docType === "production_release") {
    if (!req.docId || !req.requesterId) return []
    const rows = await t.execute<{ id: string }>(
      sql`select id from production_reviewers(${orgId},${req.docId},${req.requesterId})`,
    )
    return rows.map((r) => r.id)
  }
  const step = req.steps[req.currentStep]
  if (!step) return []
  const { approvals, modules } = await getFeatures(orgId, t)
  if (!modules.hr && (step.approverType === "manager" || step.approverType === "department_head"))
    return []
  if (req.retailPayload && req.docType) {
    const assigned = step.approverType === "role" && step.approverRole === "assigned"
    const ids = assigned ? [] : await resolveStep(t, orgId, req, step)
    const candidates = assigned
      ? undefined
      : ids.length && (approvals.allowSelfApproval || ids.some((id) => id !== req.requesterId))
        ? ids
        : await owners(t, orgId)
    const reviewers = await t
      .select({ id: member.userId })
      .from(member)
      .where(
        and(
          eq(member.organizationId, orgId),
          candidates
            ? inArray(member.userId, candidates)
            : sql`retail_scoped(${orgId}::uuid,${member.userId})`,
          reviewFilter(orgId, member.userId, req.docType, req.retailPayload, "approve"),
        ),
      )
    return reviewers
      .map((r) => r.id)
      .filter((id) => approvals.allowSelfApproval || id !== req.requesterId)
  }
  let people = await resolveStep(t, orgId, req, step)
  if (!people.length) people = await owners(t, orgId)
  if (!approvals.allowSelfApproval && req.requesterId) {
    const others = people.filter((p) => p !== req.requesterId)
    if (others.length) return [...new Set(others)]
    return (await owners(t, orgId)).filter((p) => p !== req.requesterId)
  }
  return [...new Set(people)]
}

// ---------- Deciding ----------

/**
 * Approves or rejects the current step. A rejection ends the request; an
 * approval moves to the next step, or approves the request after the last.
 * Row-locked, and one decision per step (unique in SQL), so two approvers
 * clicking at once can't both decide it.
 */
export async function decide(
  ctx: ApprovalsContext,
  requestId: string,
  input: { approved: boolean; note?: string | null },
) {
  if (!isUuid(requestId)) throw notFound()
  const note = input.note?.trim().slice(0, 1000) || null
  if (!input.approved && !note)
    throw new ApprovalError("Say why you're rejecting it.", 400, { note: "Add a reason" })
  return db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(approvalRequest)
      .where(and(eq(approvalRequest.id, requestId), eq(approvalRequest.orgId, ctx.orgId)))
      .for("update")
    if (!req) throw notFound()
    if (req.status !== "pending") throw new ApprovalError("This has already been decided.", 409)
    await requireDocumentModule(tx, ctx.orgId, req.docType)
    const allowed = await approversFor(ctx.orgId, req, tx)
    if (!allowed.includes(ctx.user.id))
      throw new ApprovalError(
        req.requesterId === ctx.user.id
          ? "You can't approve your own request."
          : "You're not an approver for this step.",
        403,
      )

    await tx.insert(approvalDecision).values({
      orgId: ctx.orgId,
      requestId,
      step: req.currentStep,
      deciderId: ctx.user.id,
      approved: input.approved,
      note,
    })
    const last = req.currentStep >= req.steps.length - 1
    const status = !input.approved ? "rejected" : last ? "approved" : "pending"
    const [updated] = await tx
      .update(approvalRequest)
      .set({
        status,
        currentStep: status === "pending" ? req.currentStep + 1 : req.currentStep,
        decidedAt: status === "pending" ? null : new Date(),
      })
      .where(eq(approvalRequest.id, requestId))
      .returning()
    if (!updated) throw new Error("update failed")
    if (status !== "pending")
      await emit(tx, {
        orgId: ctx.orgId,
        type: "approval.decided",
        payload: {
          requestId,
          docType: req.docType,
          docId: req.docId,
          approved: status === "approved",
        },
        ref: { type: "approval_request", id: requestId },
        actorId: ctx.user.id,
      })
    else
      await emit(tx, {
        orgId: ctx.orgId,
        type: "approval.requested",
        payload: { requestId, docType: req.docType, docId: req.docId },
        ref: { type: "approval_request", id: requestId },
        actorId: ctx.user.id,
      })
    return updated
  })
}

/**
 * The owning module holds its document lock. A delivery may be delayed or retried
 * after a new submission: only the latest request and its final decision count.
 * Older callers without an event ID still have to match the persisted decision.
 */
export async function matchesDecision(
  tx: Tx,
  orgId: string,
  subject: Pick<ApprovalSubject, "docType" | "docId" | "amountCents" | "currency">,
  result: { requestId?: string; approved: boolean; actorId: string | null },
) {
  const [request] = await tx
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, orgId),
        eq(approvalRequest.docType, subject.docType),
        eq(approvalRequest.docId, subject.docId),
      ),
    )
    .orderBy(desc(approvalRequest.createdAt), desc(approvalRequest.id))
    .limit(1)
    .for("share")
  if (
    !request ||
    (result.requestId !== undefined && request.id !== result.requestId) ||
    request.status !== (result.approved ? "approved" : "rejected") ||
    request.amountCents !== subject.amountCents ||
    request.currency !== subject.currency
  )
    return false
  // Keep a paused delivery retryable instead of acknowledging it as posted.
  await requireDocumentModule(tx, orgId, request.docType)
  const [decision] = await tx
    .select()
    .from(approvalDecision)
    .where(
      and(
        eq(approvalDecision.orgId, orgId),
        eq(approvalDecision.requestId, request.id),
        eq(approvalDecision.step, request.currentStep),
      ),
    )
  return (
    !!decision && decision.approved === result.approved && decision.deciderId === result.actorId
  )
}

// ---------- Reading ----------

/** Requests waiting on this person, oldest first. */
export async function inbox(ctx: ApprovalsContext) {
  const pending = await db
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, ctx.orgId),
        eq(approvalRequest.status, "pending"),
        inArray(approvalRequest.docType, await enabledDocuments(ctx.orgId)),
      ),
    )
    .orderBy(asc(approvalRequest.createdAt), asc(approvalRequest.id))
  // A limit here would starve people behind other reviewers' requests.
  // Reuse identical routing decisions only within this read. Site-dependent
  // approvals must still be resolved against each individual payload.
  const routes = new Map<string, boolean>()
  const mine = []
  for (const r of pending) {
    const key =
      r.retailPayload || r.docType === "production_release" || r.docType === "production_time"
        ? null
        : JSON.stringify([r.steps[r.currentStep], r.requesterId, r.departmentId])
    let eligible = key ? routes.get(key) : undefined
    if (eligible === undefined) {
      eligible = (await approversFor(ctx.orgId, r)).includes(ctx.user.id)
      if (key) routes.set(key, eligible)
    }
    if (eligible) mine.push(r)
  }
  return withNames(mine)
}

export async function listRequests(
  orgId: string,
  opts: { status?: ApprovalRequest["status"]; requesterId?: string; limit?: number } = {},
) {
  const rows = await db
    .select({
      record: approvalRequest,
      canExecute: opts.requesterId
        ? sql<boolean>`${reviewFilter(orgId, opts.requesterId, approvalRequest.docType, approvalRequest.retailPayload, "execute")}`
        : sql<boolean>`false`,
    })
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, orgId),
        inArray(approvalRequest.docType, await enabledDocuments(orgId)),
        opts.status ? eq(approvalRequest.status, opts.status) : undefined,
        opts.requesterId ? eq(approvalRequest.requesterId, opts.requesterId) : undefined,
      ),
    )
    .orderBy(
      sql`case when ${approvalRequest.retailPayload} is not null and ${approvalRequest.executedAt} is null and ${approvalRequest.status} in ('pending','approved') then 0 else 1 end`,
      desc(approvalRequest.createdAt),
    )
    .limit(Math.min(Math.max(opts.limit ?? 50, 1), 200))
    .then((entries) => entries.map(({ record, canExecute }) => ({ ...record, canExecute })))
  const rejected = rows.filter((r) => r.status === "rejected").map((r) => r.id)
  const notes = new Map(
    rejected.length
      ? (
          await db
            .select({ id: approvalDecision.requestId, note: approvalDecision.note })
            .from(approvalDecision)
            .where(
              and(
                eq(approvalDecision.orgId, orgId),
                eq(approvalDecision.approved, false),
                inArray(approvalDecision.requestId, rejected),
              ),
            )
        ).map((r) => [r.id, r.note] as const)
      : [],
  )
  return withNames(rows.map((r) => ({ ...r, rejectionNote: notes.get(r.id) ?? null })))
}

async function withNames<R extends ApprovalRequest>(rows: R[]) {
  const ids = [...new Set(rows.map((r) => r.requesterId).filter((x): x is string => !!x))]
  const names = ids.length
    ? new Map(
        (
          await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
        ).map((u) => [u.id, u.name]),
      )
    : new Map<string, string>()
  return rows.map((r) => ({
    ...r,
    requesterName: r.requesterId ? (names.get(r.requesterId) ?? null) : null,
  }))
}

/** One request with its decisions and who can decide the current step. */
export async function getRequest(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [req] = await db
    .select()
    .from(approvalRequest)
    .where(and(eq(approvalRequest.id, id), eq(approvalRequest.orgId, orgId)))
  if (!req || !(await enabledDocuments(orgId)).includes(req.docType)) return null
  return describe(orgId, req)
}

/** The latest request for a document, if it ever needed approval. */
export async function approvalFor(
  orgId: string,
  docType: ApprovalSubject["docType"],
  docId: string,
) {
  if (!isUuid(docId) || !(await enabledDocuments(orgId)).includes(docType)) return null
  const [req] = await db
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, orgId),
        eq(approvalRequest.docType, docType),
        eq(approvalRequest.docId, docId),
      ),
    )
    .orderBy(desc(approvalRequest.createdAt))
    .limit(1)
  return req ? describe(orgId, req) : null
}

async function describe(orgId: string, req: ApprovalRequest) {
  const [decisions, approvers] = await Promise.all([
    db
      .select({
        id: approvalDecision.id,
        step: approvalDecision.step,
        approved: approvalDecision.approved,
        note: approvalDecision.note,
        decidedAt: approvalDecision.decidedAt,
        deciderId: approvalDecision.deciderId,
        deciderName: user.name,
      })
      .from(approvalDecision)
      .leftJoin(user, eq(user.id, approvalDecision.deciderId))
      .where(and(eq(approvalDecision.requestId, req.id), eq(approvalDecision.orgId, orgId)))
      .orderBy(asc(approvalDecision.step)),
    req.status === "pending" ? approversFor(orgId, req) : Promise.resolve([]),
  ])
  const ids = [...new Set([...approvers, ...(req.requesterId ? [req.requesterId] : [])])]
  const names = ids.length
    ? new Map(
        (
          await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
        ).map((u) => [u.id, u.name]),
      )
    : new Map<string, string>()
  return {
    ...req,
    requesterName: req.requesterId ? (names.get(req.requesterId) ?? null) : null,
    decisions,
    approvers: approvers.map((id) => ({ id, name: names.get(id) ?? "Someone" })),
    stepLabels: req.steps.map((s) => {
      if (s.approverType !== "role") return APPROVER_LABELS[s.approverType]
      if (s.approverRole === "assigned") return "Assigned site reviewer"
      if (s.approverRole === "admin") return "Administrator or owner"
      return "Owner"
    }),
  }
}

// ---------- Notifications (wired as event subscribers by the app) ----------

/** Tells the people who can decide the current step that something is waiting. */
export async function notifyApprovers(orgId: string, requestId: string) {
  const [req] = await db
    .select()
    .from(approvalRequest)
    .where(and(eq(approvalRequest.id, requestId), eq(approvalRequest.orgId, orgId)))
  if (!req || req.status !== "pending" || !(await enabledDocuments(orgId)).includes(req.docType))
    return
  const to = await approversFor(orgId, req)
  await notify({
    orgId,
    to,
    type: "approval.needed",
    title: `Approval needed: ${req.title}`,
    body:
      req.docType === "production_time"
        ? "Check the stopped timers before output is posted."
        : req.docType === "production_release"
          ? "Check the draft and route before release."
          : `${DOC_TYPE_LABELS[req.docType]} · ${formatMoney(req.amountCents, req.currency)}${
              req.steps.length > 1 ? ` · step ${req.currentStep + 1} of ${req.steps.length}` : ""
            }`,
    link: "/approvals",
  })
}

/** Tells the requester how it went. */
export async function notifyRequester(orgId: string, requestId: string) {
  const [req] = await db
    .select()
    .from(approvalRequest)
    .where(and(eq(approvalRequest.id, requestId), eq(approvalRequest.orgId, orgId)))
  if (
    !req?.requesterId ||
    req.status === "pending" ||
    req.status === "cancelled" ||
    !(await enabledDocuments(orgId)).includes(req.docType)
  )
    return
  await notify({
    orgId,
    to: [req.requesterId],
    type: "approval.decided",
    title: `${req.status === "approved" ? "Approved" : "Rejected"}: ${req.title}`,
    link: req.retailPayload ? "/approvals" : req.link,
  })
}

/** People in the organization, for choosing approvers. */
export async function approverOptions(orgId: string) {
  const [people, departments] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, role: member.role })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, orgId))
      .orderBy(asc(user.name)),
    !(await getFeatures(orgId)).modules.hr
      ? []
      : db
          .select({ id: hrDepartment.id, name: hrDepartment.name })
          .from(hrDepartment)
          .where(eq(hrDepartment.orgId, orgId))
          .orderBy(asc(hrDepartment.name)),
  ])
  return {
    people,
    departments,
    docTypes: (await enabledDocuments(orgId)).filter(
      (d) => d !== "production_release" && d !== "production_time",
    ),
  }
}

/** Returned after the request commits. The caller must not show a payment or adjustment receipt. */
export class ReviewPending extends ApprovalError {
  constructor(readonly requestId: string) {
    super(
      "Sent for approval. No money or stock has changed. An authorized operator can complete it after review.",
      409,
    )
  }
}

export type RetailSubject = ApprovalSubject & {
  docType: "pos_refund" | "stock_variance"
  retailPayload: Record<string, unknown>
}

/** Run inside the owning transaction after locking the shift/sale or stock level.
 * An approval authorizes only the requester or an assigned executor for this snapshot. */
export async function retailReview(
  tx: Tx,
  ctx: ApprovalsContext,
  subject: RetailSubject,
  requestId?: string,
) {
  await tx.execute(sql`select locked_org_settings(${ctx.orgId}::uuid)`)
  const right = async (action: string) => {
    const [row] = await tx.execute<{ ok: boolean }>(
      sql`select ${reviewFilter(ctx.orgId, ctx.user.id, subject.docType, subject.retailPayload, action)} ok`,
    )
    return row?.ok
  }
  if (!(await right(requestId ? "execute" : "request")))
    throw new ApprovalError("This action is outside your assignment.", 403)
  if (!requestId) {
    const [open] = await tx
      .select({ id: approvalRequest.id })
      .from(approvalRequest)
      .where(
        and(
          eq(approvalRequest.orgId, ctx.orgId),
          eq(approvalRequest.docType, subject.docType),
          eq(approvalRequest.docId, subject.docId),
          subject.docType === "stock_variance"
            ? sql`${approvalRequest.retailPayload}->>'locationId'=${subject.retailPayload.locationId}`
            : undefined,
          inArray(approvalRequest.status, ["pending", "approved"]),
          isNull(approvalRequest.executedAt),
        ),
      )
    if (open)
      throw new ApprovalError(
        "There is an unfinished request for this record. Check Approvals.",
        409,
      )
    const result = await submitForApproval(ctx, subject, tx)
    if (result.status === "pending") return new ReviewPending(result.requestId)
    if (!(await right("direct")))
      throw new ApprovalError(
        "Your assignment requires a review. Ask the owner to enable a matching approval rule.",
        403,
      )
    return null
  }
  await requireDocumentModule(tx, ctx.orgId, subject.docType)
  const [req] = await tx
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, ctx.orgId),
        eq(approvalRequest.id, requestId),
        eq(approvalRequest.docType, subject.docType),
        eq(approvalRequest.docId, subject.docId),
        sql`(${approvalRequest.requesterId}=${ctx.user.id}::uuid or retail_scoped(${ctx.orgId}::uuid,${ctx.user.id}::uuid))`,
        reviewFilter(
          ctx.orgId,
          approvalRequest.requesterId,
          subject.docType,
          subject.retailPayload,
          "request",
        ),
      ),
    )
    .for("update")
  if (!req || req.status !== "approved" || req.executedAt)
    throw new ApprovalError("This request is not awaiting completion.", 409)
  if (
    req.amountCents !== subject.amountCents ||
    req.currency !== subject.currency ||
    !isDeepStrictEqual(
      req.docType === "pos_refund"
        ? { saleRegisterId: subject.retailPayload.saleRegisterId, ...req.retailPayload }
        : req.retailPayload,
      subject.retailPayload,
    )
  )
    throw new ApprovalError(
      "The reviewed details have changed. Cancel this request and submit a new one.",
      409,
    )
  return null
}

function scopedExecutor(ctx: ApprovalsContext) {
  return and(
    sql`retail_scoped(${ctx.orgId}::uuid,${ctx.user.id}::uuid)`,
    eq(approvalRequest.status, "approved"),
    isNull(approvalRequest.executedAt),
    reviewFilter(
      ctx.orgId,
      ctx.user.id,
      approvalRequest.docType,
      approvalRequest.retailPayload,
      "execute",
    ),
  )
}

// Approved work is not a recent-history slice. For an unscoped requester
// the host must also verify the current refund/adjust account permission.
export async function awaitingExecution(
  ctx: ApprovalsContext,
  queue: "delegated" | "own" = "delegated",
) {
  const rows = await db
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, ctx.orgId),
        inArray(approvalRequest.docType, await enabledDocuments(ctx.orgId)),
        reviewFilter(
          ctx.orgId,
          approvalRequest.requesterId,
          approvalRequest.docType,
          approvalRequest.retailPayload,
          "request",
        ),
        queue === "own"
          ? and(
              eq(approvalRequest.requesterId, ctx.user.id),
              eq(approvalRequest.status, "approved"),
              isNull(approvalRequest.executedAt),
              reviewFilter(
                ctx.orgId,
                ctx.user.id,
                approvalRequest.docType,
                approvalRequest.retailPayload,
                "execute",
              ),
            )
          : and(sql`${approvalRequest.requesterId} <> ${ctx.user.id}::uuid`, scopedExecutor(ctx)),
      ),
    )
    .orderBy(asc(approvalRequest.createdAt))
  return withNames(rows)
}

export async function retailRequest(ctx: ApprovalsContext, id: string) {
  if (!isUuid(id)) throw notFound()
  const [row] = await db
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.id, id),
        eq(approvalRequest.orgId, ctx.orgId),
        sql`(${approvalRequest.requesterId}=${ctx.user.id}::uuid or (${scopedExecutor(ctx)}))`,
        inArray(approvalRequest.docType, ["pos_refund", "stock_variance"]),
      ),
    )
  if (!row || !row.retailPayload) throw notFound()
  return row
}

export async function withdrawRetail(ctx: ApprovalsContext, id: string) {
  const row = await retailRequest(ctx, id)
  const [cancelled] = await db
    .update(approvalRequest)
    .set({ status: "cancelled", decidedAt: new Date() })
    .where(
      and(
        eq(approvalRequest.id, row.id),
        eq(approvalRequest.orgId, ctx.orgId),
        eq(approvalRequest.requesterId, ctx.user.id),
        inArray(approvalRequest.status, ["approved", "pending"]),
        isNull(approvalRequest.executedAt),
      ),
    )
    .returning({ id: approvalRequest.id })
  if (!cancelled) throw new ApprovalError("This review is already closed.", 409)
}
