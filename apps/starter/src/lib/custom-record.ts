import "server-only"
import { randomUUID } from "node:crypto"
import { requirePermission } from "@templates/auth/guards"
import { db, type RecordExtension, type Transaction } from "@templates/db"
import {
  auditLog,
  catalogItemFields,
  customerFields,
  customFieldSet,
  productFields,
} from "@templates/db/schema"
import { moduleEnabled } from "@templates/features"
import { and, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import {
  checkedValues,
  definitionSchema,
  type FieldData,
  FieldError,
  type FieldInput,
  type FieldTarget,
  fieldModules,
  fieldTargets,
  inputSchema,
  sheetField,
} from "./custom-fields"

export const fieldTables = {
  customer: customerFields,
  product: productFields,
  catalog_item: catalogItemFields,
}
type Actor = { orgId: string; user: { id: string; name: string; email: string } }

export async function fieldSet(orgId: string, target: FieldTarget, tx?: Transaction) {
  // Also lock the absence of a schema so the first required field cannot race a write.
  if (tx)
    await tx.execute(
      sql`select pg_advisory_xact_lock_shared(hashtext(${orgId}),hashtext(${"fields:" + target}))`,
    )
  const query = (tx ?? db)
    .select()
    .from(customFieldSet)
    .where(and(eq(customFieldSet.orgId, orgId), eq(customFieldSet.target, target)))
  const [row] = await (tx ? query.for("share") : query)
  return {
    schemaVersion: row?.revision ?? 0,
    fields: z.array(definitionSchema).parse(row?.fields ?? []),
  }
}

/** Call after authorizing the parent. Never return archived contents to a form. */
export async function recordFields(
  orgId: string,
  target: FieldTarget,
  id?: string,
): Promise<FieldData> {
  const { schemaVersion, fields: all } = await fieldSet(orgId, target)
  const fields = all.filter((f) => !f.archived)
  const table = fieldTables[target]
  const [row] =
    id && fields.length
      ? await db
          .select()
          .from(table)
          .where(and(eq(table.orgId, orgId), eq(table.recordId, id)))
      : []
  const values = Object.fromEntries(fields.map((f) => [f.id, row?.contents[f.id] ?? ""]))
  return { orgId, fields, schemaVersion, recordVersion: row?.revision ?? 0, values }
}

const editRequest = z.object({
  orgId: z.uuid(),
  target: z.enum(fieldTargets),
  revision: z.int().nonnegative(),
  action: z.enum(["save", "archive", "restore", "up", "down"]),
  id: z.uuid().optional(),
  label: z.string().optional(),
  kind: z.string().optional(),
  options: z.array(z.string()).optional(),
  required: z.boolean().optional(),
})
export type FieldEdit = z.infer<typeof editRequest>

export async function editField(input: FieldEdit) {
  const parsed = editRequest.safeParse(input)
  if (!parsed.success) throw new FieldError("Invalid field settings.")
  const { orgId, target, revision, action, id, ...changes } = parsed.data
  const ctx = await requirePermission({ organization: ["update"] })
  if (ctx.orgId !== orgId || !(await moduleEnabled(orgId, fieldModules[target])))
    throw new FieldError("This business or module is no longer available.")
  await db.transaction(async (tx) => {
    // Keep the same lock order as stock tracking: organization, then schema.
    await tx.execute(sql`select locked_org_settings(${orgId})`)
    // Serialize initial creation too, before a set exists to lock.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${orgId}),hashtext(${"fields:" + target}))`,
    )
    const { schemaVersion, fields } = await fieldSet(orgId, target, tx)
    if (schemaVersion !== revision)
      throw new FieldError("Another admin changed these fields. Reload before editing.")
    const index = fields.findIndex((f) => f.id === id)
    const current = fields[index]
    if ((id || action !== "save") && !current) throw new FieldError("Field not found.")
    const fieldId = id ?? randomUUID()
    if (action === "save") {
      const result = definitionSchema.safeParse({ ...changes, id: fieldId, archived: false })
      if (!result.success)
        throw new FieldError(
          "Use a label of 1–60 characters. Dropdowns need 2–20 different options, each up to 60 characters.",
        )
      const next = result.data
      if (
        current &&
        (current.archived ||
          current.kind !== next.kind ||
          current.options.some((o) => !next.options.includes(o)))
      )
        throw new FieldError(
          "Keep the original type and all existing choices so stored answers still work.",
        )
      if (fields.some((f) => f.id !== id && f.label.toLowerCase() === next.label.toLowerCase()))
        throw new FieldError("That label is already in use, including archived fields.")
      if (current) fields[index] = next
      else fields.push(next)
    } else if (current) {
      if (action === "restore" || action === "archive") current.archived = action === "archive"
      else {
        const step = action === "up" ? -1 : 1
        let at = index + step
        while (fields[at]?.archived) at += step
        const other = fields[at]
        if (!other || current.archived) throw new FieldError("This field cannot move further.")
        fields[at] = current
        fields[index] = other
      }
    }
    if (fields.length > 50 || fields.filter((f) => !f.archived).length > 20)
      throw new FieldError("Use up to 20 active fields and 50 total for each record type.")
    const patch = { fields, revision: revision + 1 }
    await tx
      .insert(customFieldSet)
      .values({ orgId, target, ...patch })
      .onConflictDoUpdate({ target: [customFieldSet.orgId, customFieldSet.target], set: patch })
    await tx.insert(auditLog).values({
      orgId,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      actorEmail: ctx.user.email,
      action: "custom_field.updated",
      summary: "Changed custom fields for " + target,
      metadata: { target, fieldId, action, revision: revision + 1 },
    })
  })
}

export function fieldWriter(
  ctx: Actor,
  target: FieldTarget,
  submitted?: FieldInput,
): RecordExtension {
  return async (tx, id) => {
    const { schemaVersion, fields } = await fieldSet(ctx.orgId, target, tx)
    if (!schemaVersion && submitted === undefined) return
    const parsed = inputSchema.safeParse(
      submitted ?? { schemaVersion, recordVersion: 0, values: {} },
    )
    if (!parsed.success || parsed.data.schemaVersion !== schemaVersion)
      throw new FieldError("Custom fields changed. Reload the form and try again.")
    const valid = checkedValues(fields, parsed.data.values)
    if (!fields.some((f) => !f.archived)) return
    const table = fieldTables[target]
    const where = and(eq(table.orgId, ctx.orgId), eq(table.recordId, id))
    // A first custom-only edit has no sidecar row to lock yet.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${ctx.orgId}), hashtext(${target + ":" + id}))`,
    )
    const [prior] = await tx.select().from(table).where(where).for("update")
    if ((prior?.revision ?? 0) !== parsed.data.recordVersion)
      throw new FieldError("These values changed. Reload before saving.")
    const contents = { ...prior?.contents }
    const changed: string[] = []
    for (const f of fields) {
      if (f.archived || contents[f.id] === valid[f.id]) continue
      changed.push(f.id)
      if (valid[f.id]) contents[f.id] = valid[f.id]!
      else delete contents[f.id]
    }
    if (!changed.length) return
    if (prior)
      await tx
        .update(table)
        .set({ contents, revision: prior.revision + 1 })
        .where(where)
    else await tx.insert(table).values({ orgId: ctx.orgId, recordId: id, contents })
    await tx.insert(auditLog).values({
      orgId: ctx.orgId,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      actorEmail: ctx.user.email,
      action: target + ".fields_updated",
      targetType: target,
      targetId: id,
      summary: "Updated custom fields",
      metadata: { changed },
    })
  }
}

/** Only pass IDs selected by the authorized, filtered parent export. */
export async function fieldColumns(orgId: string, target: FieldTarget, ids: string[] = []) {
  const table = fieldTables[target]
  const fields = (await fieldSet(orgId, target)).fields.filter((f) => !f.archived)
  const rows =
    fields.length && ids.length
      ? await db
          .select({ id: table.recordId, contents: table.contents })
          .from(table)
          .where(and(eq(table.orgId, orgId), inArray(table.recordId, ids)))
      : []
  const byId = new Map(rows.map((r) => [r.id, r.contents]))
  return {
    head: fields.map(sheetField),
    cells: (id: string) => fields.map((f) => byId.get(id)?.[f.id] ?? ""),
  }
}
