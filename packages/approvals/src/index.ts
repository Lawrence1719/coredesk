import "server-only"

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
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { notify } from "@templates/notifications"
import { and, asc, desc, eq, inArray } from "drizzle-orm"
import { z } from "zod"

import {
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
  if (!Number.isInteger(subject.amountCents) || subject.amountCents < 0)
    throw new ApprovalError("Amounts are whole cents.", 400)
  const features = await getFeatures(ctx.orgId, t)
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
  if (!steps.length) return { status: "approved", requestId: null, reason: "no_rule" }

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

async function owners(t: Db, orgId: string) {
  const rows = await t
    .select({ userId: member.userId })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.role, "owner")))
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
      const roles = step.approverRole === "admin" ? ["admin", "owner"] : ["owner"]
      const rows = await t
        .select({ userId: member.userId })
        .from(member)
        .where(and(eq(member.organizationId, orgId), inArray(member.role, roles)))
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
 * the department has no head, the person left), the owners decide, so a
 * request never gets stuck. The requester can't approve their own request
 * unless the business allows it, except when they are the only owner.
 */
export async function approversFor(
  orgId: string,
  req: Pick<ApprovalRequest, "requesterId" | "departmentId" | "steps" | "currentStep">,
  t: Db = db,
): Promise<string[]> {
  const step = req.steps[req.currentStep]
  if (!step) return []
  const { approvals } = await getFeatures(orgId, t)
  let people = await resolveStep(t, orgId, req, step)
  if (!people.length) people = await owners(t, orgId)
  if (!approvals.allowSelfApproval && req.requesterId) {
    const others = people.filter((p) => p !== req.requesterId)
    if (others.length) return [...new Set(others)]
    const otherOwners = (await owners(t, orgId)).filter((p) => p !== req.requesterId)
    if (otherOwners.length) return otherOwners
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

// ---------- Reading ----------

/** Requests waiting on this person, oldest first. */
export async function inbox(ctx: ApprovalsContext) {
  const pending = await db
    .select()
    .from(approvalRequest)
    .where(and(eq(approvalRequest.orgId, ctx.orgId), eq(approvalRequest.status, "pending")))
    .orderBy(asc(approvalRequest.createdAt))
    .limit(200)
  const mine = []
  for (const r of pending)
    if ((await approversFor(ctx.orgId, r)).includes(ctx.user.id)) mine.push(r)
  return withNames(mine)
}

export async function listRequests(
  orgId: string,
  opts: { status?: ApprovalRequest["status"]; requesterId?: string; limit?: number } = {},
) {
  const rows = await db
    .select()
    .from(approvalRequest)
    .where(
      and(
        eq(approvalRequest.orgId, orgId),
        opts.status ? eq(approvalRequest.status, opts.status) : undefined,
        opts.requesterId ? eq(approvalRequest.requesterId, opts.requesterId) : undefined,
      ),
    )
    .orderBy(desc(approvalRequest.createdAt))
    .limit(Math.min(Math.max(opts.limit ?? 50, 1), 200))
  return withNames(rows)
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
  if (!req) return null
  return describe(orgId, req)
}

/** The latest request for a document, if it ever needed approval. */
export async function approvalFor(
  orgId: string,
  docType: ApprovalSubject["docType"],
  docId: string,
) {
  if (!isUuid(docId)) return null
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
    stepLabels: req.steps.map((s) => APPROVER_LABELS[s.approverType]),
  }
}

// ---------- Notifications (wired as event subscribers by the app) ----------

/** Tells the people who can decide the current step that something is waiting. */
export async function notifyApprovers(orgId: string, requestId: string) {
  const [req] = await db
    .select()
    .from(approvalRequest)
    .where(and(eq(approvalRequest.id, requestId), eq(approvalRequest.orgId, orgId)))
  if (!req || req.status !== "pending") return
  const to = await approversFor(orgId, req)
  await notify({
    orgId,
    to,
    type: "approval.needed",
    title: `Approval needed: ${req.title}`,
    body: `${DOC_TYPE_LABELS[req.docType]} · ${formatMoney(req.amountCents, req.currency)}${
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
  if (!req?.requesterId || req.status === "pending" || req.status === "cancelled") return
  await notify({
    orgId,
    to: [req.requesterId],
    type: "approval.decided",
    title: `${req.status === "approved" ? "Approved" : "Rejected"}: ${req.title}`,
    link: req.link,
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
    db
      .select({ id: hrDepartment.id, name: hrDepartment.name })
      .from(hrDepartment)
      .where(eq(hrDepartment.orgId, orgId))
      .orderBy(asc(hrDepartment.name)),
  ])
  return { people, departments }
}
