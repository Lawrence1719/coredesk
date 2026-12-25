import { scopedAccess } from "@templates/db/scope"
import "server-only"

import { audit } from "@templates/audit"
import { db, type TableParams, tableWindow } from "@templates/db"
import {
  customer,
  invoice,
  invoiceLine,
  type Job,
  job,
  jobCost,
  jobSettings,
  jobStageLog,
  location,
  member,
  product,
  stockMovement,
  user,
} from "@templates/db/schema"
import { emit } from "@templates/events"
import { getFeatures } from "@templates/features"
import { issueMany, receiveMany, sendLowStockAlerts, syncReorderTasks } from "@templates/inventory"
import { createDraft as createInvoiceDraft } from "@templates/invoicing"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"

import {
  costOf,
  fieldErrors,
  formatMoney,
  type JobInput,
  type JobStatus,
  jobCosting,
  jobInputSchema,
  jobPrice,
  type LabourInput,
  labourCost,
  labourInputSchema,
  type MaterialInput,
  materialInputSchema,
  OPEN_JOB,
  type OtherCostInput,
  otherCostInputSchema,
  type SignOffInput,
  signOffInputSchema,
} from "./definitions"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Db = Tx | typeof db

export type JobsContext = { orgId: string; user: { id: string; name: string; email: string } }

export class JobError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

const isUuid = (s: string) => z.uuid().safeParse(s).success
const notFound = () => new JobError("Not found", 404)
const conflict = (m: string) => new JobError(m, 409)
const invalid = (fe: Record<string, string>) =>
  new JobError("Please fix the highlighted fields.", 400, fe)

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (!r.success) throw invalid(fieldErrors(r.error))
  return r.data
}

async function nextNumber(tx: Tx, orgId: string) {
  await tx.insert(jobSettings).values({ orgId }).onConflictDoNothing()
  const [s] = await tx
    .update(jobSettings)
    .set({ nextNumber: sql`${jobSettings.nextNumber} + 1` })
    .where(eq(jobSettings.orgId, orgId))
    .returning()
  if (!s) throw new Error("job settings missing")
  return `${s.prefix}${String(s.nextNumber - 1).padStart(4, "0")}`
}

const today = () => new Date().toISOString().slice(0, 10)
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

async function checkRefs(t: Db, orgId: string, v: z.output<typeof jobInputSchema>) {
  const [c] = await t
    .select({ id: customer.id })
    .from(customer)
    .where(and(eq(customer.id, v.customerId), eq(customer.orgId, orgId)))
  if (!c) throw invalid({ customerId: "Choose a customer from the list" })
  if (v.locationId) {
    const [l] = await t
      .select({ status: location.status })
      .from(location)
      .where(and(eq(location.id, v.locationId), eq(location.orgId, orgId)))
    if (!l || l.status !== "active") throw invalid({ locationId: "Choose an active location" })
  }
  if (v.assignedTo) {
    const [m] = await t
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, orgId), eq(member.userId, v.assignedTo)))
    if (!m) throw invalid({ assignedTo: "Choose someone in your organization" })
  }
}

const values = (v: z.output<typeof jobInputSchema>) => ({
  customerId: v.customerId,
  title: v.title,
  specs: v.specs,
  pricing: v.pricing,
  quotedPriceCents: v.quotedPrice,
  markupPercent: v.markupPercent,
  currency: v.currency,
  estMaterialsCents: v.estMaterials,
  estLabourMinutes: v.estLabourHours,
  estOtherCents: v.estOther,
  labourRateCents: v.labourRate,
  depositPercent: v.depositPercent,
  dueOn: v.dueOn,
  locationId: v.locationId,
  assignedTo: v.assignedTo,
})

/** A new job, with the business's current stages copied in. */
export async function createJob(
  ctx: JobsContext,
  input: JobInput,
  opts: { quoteId?: string | null } = {},
) {
  const v = parse(jobInputSchema, input)
  const f = await getFeatures(ctx.orgId)
  return db.transaction(async (tx) => {
    await checkRefs(tx, ctx.orgId, v)
    const [row] = await tx
      .insert(job)
      .values({
        orgId: ctx.orgId,
        number: await nextNumber(tx, ctx.orgId),
        ...values(v),
        stages: f.jobs.stages,
        quoteId: opts.quoteId ?? null,
        createdBy: ctx.user.id,
      })
      .returning()
    if (!row) throw new Error("insert failed")
    return row
  })
}

/**
 * A job from a customer's quote (sent or accepted): the customer, the work
 * described on the quote, and its total as the fixed price. One live job per quote.
 */
export async function jobFromQuote(ctx: JobsContext, quoteId: string) {
  if (!isUuid(quoteId)) throw notFound()
  const [q] = await db
    .select()
    .from(invoice)
    .where(and(eq(invoice.id, quoteId), eq(invoice.orgId, ctx.orgId)))
  if (!q || q.kind !== "quote") throw notFound()
  if (!["sent", "accepted"].includes(q.status))
    throw conflict("Only a sent or accepted quote can become a job.")
  const [existing] = await db
    .select({ id: job.id })
    .from(job)
    .where(and(eq(job.quoteId, q.id), sql`${job.status} <> 'cancelled'`))
  if (existing) throw conflict("This quote is already a job.")
  const lines = await db
    .select()
    .from(invoiceLine)
    .where(eq(invoiceLine.invoiceId, q.id))
    .orderBy(asc(invoiceLine.position))
  const f = await getFeatures(ctx.orgId)
  return createJob(
    ctx,
    {
      customerId: q.customerId,
      title: (lines[0]?.description ?? `Work quoted on ${q.number}`).slice(0, 200),
      specs: lines
        .map((l) => `• ${l.description}`)
        .join("\n")
        .slice(0, 5000),
      pricing: "fixed",
      quotedPrice: (q.totalCents / 100).toFixed(2),
      markupPercent: f.jobs.markupPercent,
      currency: q.currency as JobInput["currency"],
      labourRate: (f.jobs.labourRateCents / 100).toFixed(2),
      depositPercent: f.jobs.depositPercent,
    },
    { quoteId: q.id },
  ).catch((e) => {
    if ((e as { cause?: { code?: string } }).cause?.code === "23505")
      throw conflict("This quote is already a job.")
    throw e
  })
}

async function lockJob(tx: Tx, orgId: string, id: string) {
  if (!isUuid(id)) throw notFound()
  const [j] = await tx
    .select()
    .from(job)
    .where(and(eq(job.id, id), eq(job.orgId, orgId)))
    .for("update")
  if (!j) throw notFound()
  return j
}

/** Details and estimates change until the job is finished; the price is fixed once anything is invoiced. */
export async function updateJob(ctx: JobsContext, id: string, input: JobInput) {
  const v = parse(jobInputSchema, input)
  await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (["completed", "cancelled"].includes(j.status)) throw conflict(`This job is ${j.status}.`)
    await checkRefs(tx, ctx.orgId, v)
    if (
      (j.depositInvoiceId || j.finalInvoiceId) &&
      (v.quotedPrice !== j.quotedPriceCents ||
        v.pricing !== j.pricing ||
        v.markupPercent !== j.markupPercent ||
        v.currency !== j.currency)
    )
      throw invalid({ quotedPrice: "The price is fixed once an invoice has been made" })
    if (j.status !== "draft" && v.customerId !== j.customerId)
      throw invalid({ customerId: "A started job keeps its customer" })
    // Job costs store amounts in the job currency; returns use its source location.
    if (v.currency !== j.currency || v.locationId !== j.locationId) {
      const [cost] = await tx
        .select({ id: jobCost.id })
        .from(jobCost)
        .where(
          and(
            eq(jobCost.jobId, id),
            eq(jobCost.orgId, ctx.orgId),
            v.currency !== j.currency ? undefined : eq(jobCost.kind, "material"),
          ),
        )
        .limit(1)
      if (cost && v.currency !== j.currency)
        throw invalid({ currency: "Remove the recorded costs before changing currency" })
      if (cost)
        throw invalid({ locationId: "Return the issued materials before changing locations" })
    }
    await tx.update(job).set(values(v)).where(eq(job.id, id))
  })
}

async function invoiceFor(
  tx: Tx,
  ctx: JobsContext,
  j: Job,
  lines: { description: string; amountCents: number }[],
) {
  return createInvoiceDraft(
    ctx,
    "invoice",
    {
      customerId: j.customerId,
      issueDate: today(),
      dueOn: addDays(today(), 14),
      currency: j.currency as "USD",
      lines: lines.map((l) => ({
        description: l.description,
        quantity: "1",
        unitPrice: (l.amountCents / 100).toFixed(2),
        taxRate: "0",
      })),
    },
    tx,
  )
}

/** Starts work. With a deposit set on a fixed price, a deposit invoice is drafted. */
export async function startJob(ctx: JobsContext, id: string) {
  const started = await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (j.status !== "draft") throw conflict("This job has already started.")
    let depositInvoiceId = j.depositInvoiceId
    if (
      j.pricing === "fixed" &&
      j.depositPercent > 0 &&
      j.quotedPriceCents > 0 &&
      !depositInvoiceId
    ) {
      const inv = await invoiceFor(tx, ctx, j, [
        {
          description: `Deposit (${j.depositPercent}%) for ${j.number}: ${j.title}`,
          amountCents: Math.round((j.quotedPriceCents * j.depositPercent) / 100),
        },
      ])
      depositInvoiceId = inv.id
    }
    const [row] = await tx
      .update(job)
      .set({ status: "in_progress", startedAt: new Date(), depositInvoiceId })
      .where(eq(job.id, id))
      .returning()
    await emit(tx, {
      orgId: ctx.orgId,
      type: "job.started",
      payload: {
        jobId: id,
        customerId: j.customerId,
        priceCents: jobPrice(j),
        currency: j.currency,
      },
      ref: { type: "job", id },
      actorId: ctx.user.id,
    })
    return row ?? j
  })
  await audit(ctx, "job.started", `Started ${started.number}: ${started.title}`, {
    target: { type: "job", id },
  })
  return started
}

/** Marks the next stage done. After the last, a job that needs sign-off waits for it. */
export async function advanceStage(ctx: JobsContext, id: string, note?: string | null) {
  const f = await getFeatures(ctx.orgId)
  return db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (j.status !== "in_progress") throw conflict("Start the job first.")
    if (j.stagesDone >= j.stages.length) throw conflict("Every stage is done.")
    await tx.insert(jobStageLog).values({
      orgId: ctx.orgId,
      jobId: id,
      stageIndex: j.stagesDone,
      stage: j.stages[j.stagesDone] ?? "Stage",
      note: note?.trim().slice(0, 1000) || null,
      doneBy: ctx.user.id,
    })
    const done = j.stagesDone + 1
    const last = done >= j.stages.length
    const [row] = await tx
      .update(job)
      .set({
        stagesDone: done,
        status:
          last && f.jobs.requireSignOff && !j.signedOffAt ? "awaiting_signoff" : "in_progress",
      })
      .where(eq(job.id, id))
      .returning()
    return row ?? j
  })
}

/** Records the customer's sign-off on the finished work. */
export async function signOff(ctx: JobsContext, id: string, input: SignOffInput) {
  const v = parse(signOffInputSchema, input)
  const j = await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (!OPEN_JOB.includes(j.status)) throw conflict("Only a job in progress can be signed off.")
    if (j.stagesDone < j.stages.length)
      throw conflict("Finish every stage before the customer signs off.")
    await tx
      .update(job)
      .set({
        signedOffBy: v.name,
        signOffNote: v.note,
        signedOffAt: new Date(),
        status: "in_progress",
      })
      .where(eq(job.id, id))
    return j
  })
  await audit(ctx, "job.signed_off", `${v.name} signed off ${j.number}`, {
    target: { type: "job", id },
  })
}

/** Finishes the job: every stage done, and signed off if the business requires it. */
export async function completeJob(ctx: JobsContext, id: string) {
  const f = await getFeatures(ctx.orgId)
  const j = await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (!OPEN_JOB.includes(j.status))
      throw conflict(j.status === "draft" ? "Start the job first." : `This job is ${j.status}.`)
    if (j.stagesDone < j.stages.length)
      throw conflict(`Finish every stage first (${j.stages.length - j.stagesDone} to go).`)
    if (f.jobs.requireSignOff && !j.signedOffAt)
      throw conflict("The customer needs to sign off first.")
    await tx.update(job).set({ status: "completed", completedAt: new Date() }).where(eq(job.id, id))
    await emit(tx, {
      orgId: ctx.orgId,
      type: "job.completed",
      payload: {
        jobId: id,
        customerId: j.customerId,
        priceCents: jobPrice(j),
        costCents: j.materialCostCents + j.labourCostCents + j.otherCostCents,
        currency: j.currency,
      },
      ref: { type: "job", id },
      actorId: ctx.user.id,
    })
    return j
  })
  await audit(ctx, "job.completed", `Completed ${j.number}`, { target: { type: "job", id } })
}

export async function cancelJob(ctx: JobsContext, id: string, reason: string) {
  const why = reason.trim().slice(0, 500)
  if (!why) throw invalid({ reason: "Say why" })
  const j = await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (["completed", "cancelled"].includes(j.status)) throw conflict(`This job is ${j.status}.`)
    await tx.update(job).set({ status: "cancelled", cancelReason: why }).where(eq(job.id, id))
    return j
  })
  await audit(ctx, "job.cancelled", `Cancelled ${j.number}: ${why}`, {
    target: { type: "job", id },
  })
}

export async function deleteJob(ctx: JobsContext, id: string) {
  await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (j.status !== "draft")
      throw conflict("Only a job that hasn't started can be deleted. Cancel it instead.")
    await tx.delete(job).where(eq(job.id, id))
  })
}

/**
 * The final invoice: the quoted price (or cost plus markup), less any deposit
 * invoiced. Once per job, after it's completed.
 */
export async function invoiceJob(ctx: JobsContext, id: string) {
  const { j, inv } = await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    if (j.status !== "completed") throw conflict("Complete the job before the final invoice.")
    if (j.finalInvoiceId) throw conflict("This job has already been invoiced.")
    const price = jobPrice(j)
    let deposit = 0
    let depositNumber = ""
    if (j.depositInvoiceId) {
      const [d] = await tx
        .select()
        .from(invoice)
        .where(and(eq(invoice.id, j.depositInvoiceId), eq(invoice.orgId, ctx.orgId)))
        .for("share")
      if (d && d.status !== "void") {
        deposit = d.totalCents
        depositNumber = d.number ?? "draft deposit invoice"
      }
    }
    const lines = [{ description: `${j.number}: ${j.title}`, amountCents: price }]
    if (deposit > 0)
      lines.push({ description: `Less deposit (${depositNumber})`, amountCents: -deposit })
    const inv = await invoiceFor(tx, ctx, j, lines)
    await tx.update(job).set({ finalInvoiceId: inv.id }).where(eq(job.id, id))
    return { j, inv }
  })
  await audit(
    ctx,
    "job.invoiced",
    `Invoiced ${j.number}: ${formatMoney(inv.totalCents, j.currency)}`,
    {
      target: { type: "job", id },
    },
  )
  return inv
}

// ---------- Costs ----------

function assertOpen(j: Job) {
  if (!OPEN_JOB.includes(j.status))
    throw conflict(
      j.status === "draft" ? "Start the job before logging work." : `This job is ${j.status}.`,
    )
}

export async function logLabour(ctx: JobsContext, id: string, input: LabourInput) {
  const v = parse(labourInputSchema, input)
  return db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    assertOpen(j)
    const worker = v.workerId ?? ctx.user.id
    if (v.workerId) {
      const [m] = await tx
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.organizationId, ctx.orgId), eq(member.userId, v.workerId)))
      if (!m) throw invalid({ workerId: "Choose someone in your organization" })
    }
    const rate = v.rate ?? j.labourRateCents
    const amount = labourCost(v.minutes, rate)
    const [row] = await tx
      .insert(jobCost)
      .values({
        orgId: ctx.orgId,
        jobId: id,
        kind: "labour",
        description: v.description,
        minutes: v.minutes,
        workerId: worker,
        unitCostCents: rate,
        amountCents: amount,
        incurredOn: v.incurredOn,
        createdBy: ctx.user.id,
      })
      .returning()
    await tx
      .update(job)
      .set({
        labourMinutes: sql`${job.labourMinutes} + ${v.minutes}`,
        labourCostCents: sql`${job.labourCostCents} + ${amount}`,
      })
      .where(eq(job.id, id))
    return row
  })
}

/** Takes a stocked material for the job, at its current cost. */
export async function useMaterial(ctx: JobsContext, id: string, input: MaterialInput) {
  const v = parse(materialInputSchema, input)
  let low: Awaited<ReturnType<typeof issueMany>>["low"] = []
  const row = await db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    // Serialize retries with the job. A removed cost must stay removed:
    // its original Inventory movement remains append-only.
    if (v.requestId) {
      const [prior] = await tx
        .select()
        .from(jobCost)
        .where(and(eq(jobCost.orgId, ctx.orgId), eq(jobCost.id, v.requestId)))
      if (prior) {
        if (
          prior.jobId !== id ||
          prior.createdBy !== ctx.user.id ||
          prior.kind !== "material" ||
          prior.productId !== v.productId ||
          prior.quantityMilli !== v.quantity ||
          prior.incurredOn !== v.incurredOn
        )
          throw conflict("That submission was used for a different cost. Refresh to continue.")
        return prior
      }
      const [reversed] = await tx
        .select({ id: stockMovement.id })
        .from(stockMovement)
        .where(and(eq(stockMovement.orgId, ctx.orgId), eq(stockMovement.id, v.requestId)))
      if (reversed)
        throw conflict("This issue was already reversed. Refresh before recording new material.")
    }
    assertOpen(j)
    if (!j.locationId)
      throw invalid({ locationId: "Set where this job's materials come from first" })
    if (!(await scopedAccess(ctx, "inventory.move", j.locationId, tx)).allowed)
      throw conflict("You cannot move stock at this job’s location.")
    const r = await issueMany(
      ctx,
      {
        locationId: j.locationId,
        movementId: v.requestId,
        items: [{ productId: v.productId, quantityMilli: v.quantity }],
        reason: "used",
        reference: j.number,
      },
      tx,
    )
    low = r.low
    // Inventory holds the product lock until this transaction commits.
    const [p] = await tx
      .select()
      .from(product)
      .where(and(eq(product.id, v.productId), eq(product.orgId, ctx.orgId)))

    if (!p) throw invalid({ productId: "Choose a material from the list" })
    if (p.currency !== j.currency) throw conflict("Choose a material in the job currency.")
    const movement = r.movements[0]
    if (!movement || movement.unitCostCents === null)
      throw new Error("Missing job material movement")
    const amount = costOf(v.quantity, movement.unitCostCents)
    const [c] = await tx
      .insert(jobCost)
      .values({
        orgId: ctx.orgId,
        jobId: id,
        id: movement.id,
        kind: "material",
        description: p.name,
        productId: p.id,
        quantityMilli: v.quantity,
        unitCostCents: movement.unitCostCents,
        amountCents: amount,
        incurredOn: v.incurredOn,
        createdBy: ctx.user.id,
      })
      .returning()
    await tx
      .update(job)
      .set({ materialCostCents: sql`${job.materialCostCents} + ${amount}` })
      .where(eq(job.id, id))
    return c
  })
  await sendLowStockAlerts(ctx, low)
  return row
}

export async function addOtherCost(ctx: JobsContext, id: string, input: OtherCostInput) {
  const v = parse(otherCostInputSchema, input)
  return db.transaction(async (tx) => {
    const j = await lockJob(tx, ctx.orgId, id)
    assertOpen(j)
    const [row] = await tx
      .insert(jobCost)
      .values({
        orgId: ctx.orgId,
        jobId: id,
        kind: "other",
        description: v.description,
        amountCents: v.amount,
        incurredOn: v.incurredOn,
        createdBy: ctx.user.id,
      })
      .returning()
    await tx
      .update(job)
      .set({ otherCostCents: sql`${job.otherCostCents} + ${v.amount}` })
      .where(eq(job.id, id))
    return row
  })
}

/** Removes a cost logged by mistake while the job is open. Materials go back into stock. */
export async function removeCost(
  ctx: JobsContext,
  costId: string,
  { canReturnStock }: { canReturnStock: boolean },
) {
  if (!isUuid(costId)) throw notFound()
  const returned = await db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(jobCost)
      .where(and(eq(jobCost.id, costId), eq(jobCost.orgId, ctx.orgId)))
      .for("update")
    if (!c) throw notFound()
    const j = await lockJob(tx, ctx.orgId, c.jobId)
    assertOpen(j)
    if (c.kind === "material") {
      if (!canReturnStock)
        throw conflict("You need permission to move inventory to return materials.")
      if (!c.productId || !c.quantityMilli || !j.locationId)
        throw conflict("Restore the material location before returning stock.")
      if (!(await scopedAccess(ctx, "inventory.move", j.locationId, tx)).allowed)
        throw conflict("You cannot return stock at this job’s location.")
      const [p] = await tx
        .select({ currency: product.currency })
        .from(product)
        .where(eq(product.id, c.productId))
      await receiveMany(
        ctx,
        {
          locationId: j.locationId,
          items: [
            {
              productId: c.productId,
              quantityMilli: c.quantityMilli,
              unitCostCents: c.unitCostCents,
              currency: p?.currency ?? j.currency,
            },
          ],
          reference: j.number,
          note: "Returned from job",
          updateCost: false,
        },
        tx,
      )
    }
    await tx.delete(jobCost).where(eq(jobCost.id, c.id))
    await tx
      .update(job)
      .set(
        c.kind === "material"
          ? { materialCostCents: sql`${job.materialCostCents} - ${c.amountCents}` }
          : c.kind === "labour"
            ? {
                labourCostCents: sql`${job.labourCostCents} - ${c.amountCents}`,
                labourMinutes: sql`${job.labourMinutes} - ${c.minutes ?? 0}`,
              }
            : { otherCostCents: sql`${job.otherCostCents} - ${c.amountCents}` },
      )
      .where(eq(job.id, j.id))
    return c.kind === "material" ? c.productId : null
  })
  if (returned) await syncReorderTasks(ctx, [returned])
}

// ---------- Reading ----------

export async function listJobs(
  orgId: string,
  opts: {
    table?: TableParams
    status?: JobStatus | JobStatus[]
    customerId?: string
    limit?: number
  } = {},
) {
  const pagination = tableWindow(
    opts.table,
    { number: job.number, customer: customer.name, status: job.status },
    [job.number, job.title, customer.name, user.name],
    opts.limit,
  )
  const statuses = opts.status ? (Array.isArray(opts.status) ? opts.status : [opts.status]) : null
  const rows = await db
    .select({ ...pagination.count, j: job, customerName: customer.name, assigneeName: user.name })
    .from(job)
    .innerJoin(customer, eq(customer.id, job.customerId))
    .leftJoin(user, eq(user.id, job.assignedTo))
    .where(
      and(
        pagination.search,
        eq(job.orgId, orgId),
        statuses ? inArray(job.status, statuses) : undefined,
        opts.customerId && isUuid(opts.customerId)
          ? eq(job.customerId, opts.customerId)
          : undefined,
      ),
    )
    .orderBy(...pagination.order(desc(job.createdAt), desc(job.id)))
    .limit(pagination.limit)
    .offset(pagination.offset)
  return rows.map((r) => ({
    ...(opts.table ? { matching: r.matching } : {}),
    ...r.j,
    customerName: r.customerName,
    assigneeName: r.assigneeName,
    costing: jobCosting(r.j),
  }))
}

export async function getJob(orgId: string, id: string) {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({
      j: job,
      customerName: customer.name,
      assigneeName: user.name,
      locationName: location.name,
    })
    .from(job)
    .innerJoin(customer, eq(customer.id, job.customerId))
    .leftJoin(user, eq(user.id, job.assignedTo))
    .leftJoin(location, eq(location.id, job.locationId))
    .where(and(eq(job.id, id), eq(job.orgId, orgId)))
  if (!row) return null
  const worker = sql<string | null>`(select name from "user" w where w.id = ${jobCost.workerId})`
  const [costs, stages, invoices] = await Promise.all([
    db
      .select({ c: jobCost, workerName: worker, unit: product.unit })
      .from(jobCost)
      .leftJoin(product, eq(product.id, jobCost.productId))
      .where(eq(jobCost.jobId, id))
      .orderBy(desc(jobCost.incurredOn), desc(jobCost.createdAt)),
    db
      .select({ s: jobStageLog, byName: user.name })
      .from(jobStageLog)
      .leftJoin(user, eq(user.id, jobStageLog.doneBy))
      .where(eq(jobStageLog.jobId, id))
      .orderBy(asc(jobStageLog.stageIndex)),
    db
      .select({
        id: invoice.id,
        number: invoice.number,
        status: invoice.status,
        totalCents: invoice.totalCents,
        kind: invoice.kind,
      })
      .from(invoice)
      .where(
        and(
          eq(invoice.orgId, orgId),
          inArray(
            invoice.id,
            [row.j.depositInvoiceId, row.j.finalInvoiceId, row.j.quoteId].filter(
              (x): x is string => !!x,
            ),
          ),
        ),
      ),
  ])
  return {
    ...row.j,
    customerName: row.customerName,
    assigneeName: row.assigneeName,
    locationName: row.locationName,
    costs: costs.map(({ c, workerName, unit }) => ({ ...c, workerName, unit })),
    stageLog: stages.map(({ s, byName }) => ({ ...s, byName })),
    quote: invoices.find((i) => i.id === row.j.quoteId) ?? null,
    depositInvoice: invoices.find((i) => i.id === row.j.depositInvoiceId) ?? null,
    finalInvoice: invoices.find((i) => i.id === row.j.finalInvoiceId) ?? null,
    costing: jobCosting(row.j),
  }
}

/** Counts and margin for the jobs overview. */
export async function jobsSummary(orgId: string) {
  const rows = await db
    .select({ status: job.status, n: sql<number>`count(*)::int`.mapWith(Number) })
    .from(job)
    .where(eq(job.orgId, orgId))
    .groupBy(job.status)
  const n = (s: string) => rows.find((r) => r.status === s)?.n ?? 0
  const done = await db
    .select()
    .from(job)
    .where(and(eq(job.orgId, orgId), eq(job.status, "completed")))
    .orderBy(desc(job.completedAt))
    .limit(50)
  return {
    draft: n("draft"),
    inProgress: n("in_progress"),
    awaitingSignOff: n("awaiting_signoff"),
    completed: n("completed"),
    toInvoice: done.filter((j) => !j.finalInvoiceId).length,
    recent: done.slice(0, 10).map((j) => ({ ...j, costing: jobCosting(j) })),
  }
}

/** For the job form. */
export async function jobOptions(orgId: string) {
  const [customers, locations, people, materials] = await Promise.all([
    db
      .select({ id: customer.id, name: customer.name })
      .from(customer)
      .where(and(eq(customer.orgId, orgId), eq(customer.isCustomer, true)))
      .orderBy(asc(customer.name)),
    db
      .select({ id: location.id, name: location.name })
      .from(location)
      .where(and(eq(location.orgId, orgId), eq(location.status, "active")))
      .orderBy(asc(location.name)),
    db
      .select({ id: user.id, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, orgId))
      .orderBy(asc(user.name)),
    db
      .select({
        id: product.id,
        name: product.name,
        sku: product.sku,
        unit: product.unit,
        currency: product.currency,
      })
      .from(product)
      .where(and(eq(product.orgId, orgId), eq(product.status, "active")))
      .orderBy(asc(product.name)),
  ])
  return { customers, locations, people, materials }
}
