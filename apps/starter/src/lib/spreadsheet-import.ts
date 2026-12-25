import "server-only"
import "./retail"
import { randomUUID } from "node:crypto"
import { AuthError } from "@templates/auth/guards"
import { untrackedInputSchema } from "@templates/catalog/definitions"
import { customerInputSchema } from "@templates/crm/definitions"
import { db } from "@templates/db"
import { CreationConflict, creationAttempt } from "@templates/db/creation"
import {
  auditLog,
  catalogItem,
  crmActivity,
  customer,
  itemClaim,
  posSettings,
  product,
} from "@templates/db/schema"
import { getFeatures } from "@templates/features"
import { productInputSchema } from "@templates/inventory/definitions"
import { and, eq, inArray, or, sql } from "drizzle-orm"
import { z } from "zod"
import {
  checkedValues,
  type FieldDefinition,
  FieldError,
  fieldName,
  sheetField,
} from "./custom-fields"
import { fieldSet, fieldTables } from "./custom-record"
import { requireModulePermission } from "./module-access"
import {
  type ImportKind,
  type ImportResult,
  type ImportReview,
  importKinds,
  maxBytes,
  maxColumns,
  maxRows,
  sheetColumns,
  sheets,
} from "./spreadsheet"

const request = z.object({
  orgId: z.uuid(),
  requestId: z.uuid().optional(),
  kind: z.enum(importKinds),
  rows: z
    .array(
      z.object({
        line: z.int().positive(),
        values: z
          .array(
            z
              .string()
              .max(4096)
              .regex(/^[^\0]*$/),
          )
          .max(maxColumns),
      }),
    )
    .min(2)
    .max(maxRows + 1),
})
function access(kind: ImportKind, orgId: string) {
  switch (kind) {
    case "customers":
      return requireModulePermission("crm", { customer: ["write"] }, orgId)
    case "products":
      return requireModulePermission("inventory", { inventory: ["manage"] }, orgId)
    case "catalog":
      return requireModulePermission("pos", { pos: ["manage"] }, orgId)
  }
}
function parse(kind: ImportKind, v: Record<string, string>) {
  if (kind === "customers")
    return customerInputSchema.safeParse({
      ...v,
      kind: v.type?.toLowerCase() || "company",
      status: v.status?.toLowerCase() || "active",
      tags: v.tags?.replaceAll(";", ","),
    })
  const item = { ...v, currency: v.currency?.toUpperCase() }
  if (kind === "catalog")
    return untrackedInputSchema.safeParse({ ...item, kind: v.kind?.toLowerCase() })
  return productInputSchema.safeParse({
    ...item,
    reorderPoint: v.reorder_point,
    reorderQty: v.reorder_qty,
    replenishment: v.replenishment?.toLowerCase() || undefined,
  })
}

const key = (value: string) => value.trim().toLowerCase()
type Entry = ImportReview & { keys: string[]; currency?: string }

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function prepare(
  { orgId, kind, rows }: z.infer<typeof request>,
  actorId: string,
  fields: FieldDefinition[],
) {
  const headers = rows[0]!.values.map((v) =>
    key(v).startsWith("field:") ? key(v) : key(v).replace(/[\s-]+/g, "_"),
  )
  const spec = sheets[kind],
    allowed = [...sheetColumns(kind), ...spec.readOnly, ...fields.map((f) => key(sheetField(f)))]
  if (headers.includes("") || new Set(headers).size !== headers.length)
    return { error: "Each column needs a unique heading. Use the template as a guide." }
  const unknown = headers.filter((h) => !allowed.includes(h)),
    missing = spec.required.filter((h) => !headers.includes(h))
  if (unknown.length || missing.length)
    return {
      error: [
        unknown.length ? "Unknown columns: " + unknown.join(", ") : "",
        missing.length ? "Missing columns: " + missing.join(", ") : "",
      ]
        .filter(Boolean)
        .join(". "),
    }

  const people: (typeof customer.$inferInsert)[] = [],
    products: (typeof product.$inferInsert)[] = [],
    items: (typeof catalogItem.$inferInsert)[] = []
  const extras: { orgId: string; recordId: string; contents: Record<string, string> }[] = []
  const entries: Entry[] = []
  const seen = new Map<string, number>()
  for (const { line, values } of rows.slice(1)) {
    const v: Record<string, string> = Object.fromEntries(
      headers.map((h, i) => [h, values[i]?.trim() ?? ""]),
    )
    const row: Entry = {
      line,
      name: v.name || "—",
      detail:
        kind === "customers"
          ? v.email || v.phone || v.type || "company"
          : [v.sku || "Automatic on import", v.currency, v.price].filter(Boolean).join(" · "),
      keys: [],
    }
    entries.push(row)
    if (values.length !== headers.length) {
      row.error = "Column count does not match the header."
      continue
    }
    const blank = spec.required.filter((h) => !v[h])
    if (blank.length) {
      row.error = "Required: " + blank.join(", ")
      continue
    }
    if (kind !== "customers") {
      const invalid = ["price", "cost", "reorder_point", "reorder_qty"].find(
        (field) => v[field] && !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v[field]!),
      )
      if (invalid) {
        row.error = invalid + ": use a number like 12 or 12.50."
        continue
      }
    }
    const result = parse(kind, v)
    if (!result.success) {
      row.error = result.error.issues
        .map((issue) => String(issue.path[0]) + ": " + issue.message)
        .join("; ")
      continue
    }
    const id = randomUUID()
    try {
      const contents = checkedValues(
        fields,
        Object.fromEntries(fields.map((f) => [f.id, v[key(sheetField(f))] ?? ""])),
      )
      if (Object.keys(contents).length) extras.push({ orgId, recordId: id, contents })
    } catch (e) {
      if (!(e instanceof FieldError)) throw e
      row.error =
        fields
          .flatMap((f) => {
            const message = e.fieldErrors?.[fieldName(f.id)]
            return message
              ? [message.startsWith(f.label + " ") ? message : f.label + ": " + message]
              : []
          })
          .join("; ") || e.message
      continue
    }
    const data = result.data
    if ("email" in data) {
      row.keys = ["name:" + key(data.name)]
      if (data.email) row.keys.push("email:" + key(data.email))
      people.push({ ...data, id, orgId, createdBy: actorId })
    } else {
      row.keys = [
        ...new Set(
          [data.sku, data.barcode].flatMap((value) => (value ? ["SKU/barcode:" + key(value)] : [])),
        ),
      ]
      if ("kind" in data) {
        row.currency = data.currency
        const { price, ...item } = data
        items.push({ ...item, id, orgId, priceCents: price })
      } else {
        const { price, cost, reorderPoint, reorderQty, ...item } = data
        products.push({
          ...item,
          id,
          orgId,
          priceCents: price,
          costCents: cost,
          reorderPointMilli: reorderPoint,
          reorderQtyMilli: reorderQty,
        })
      }
    }
    for (const id of row.keys) {
      const first = seen.get(id)
      if (first) {
        row.error = "Duplicate " + id.split(":")[0] + " from row " + first + "."
        break
      }
      seen.set(id, line)
    }
  }

  return { batch: { entries, seen, people, products, items, extras } }
}

async function findConflicts(tx: Tx, orgId: string, kind: ImportKind, seen: Map<string, number>) {
  const keys = (prefix: string) =>
    [...seen.keys()]
      .filter((k) => k.startsWith(prefix + ":"))
      .map((k) => k.slice(prefix.length + 1))
  const existing = new Set<string>()
  if (kind === "customers") {
    const matches = await tx
      .select({ name: customer.name, email: customer.email })
      .from(customer)
      .where(
        and(
          eq(customer.orgId, orgId),
          eq(customer.isCustomer, true),
          or(
            inArray(sql`lower(trim(${customer.name}))`, keys("name")),
            inArray(sql`lower(trim(${customer.email}))`, keys("email")),
          ),
        ),
      )
    for (const r of matches) {
      existing.add("name:" + key(r.name))
      if (r.email) existing.add("email:" + key(r.email))
    }
  } else {
    const matches = await tx
      .select({ code: itemClaim.code })
      .from(itemClaim)
      .where(and(eq(itemClaim.orgId, orgId), inArray(itemClaim.code, keys("SKU/barcode"))))
    for (const r of matches) existing.add("SKU/barcode:" + r.code)
  }
  return existing
}

/** Preview and commit both validate the original cells. A client cannot submit a pre-approved projection. */
export async function importSheet(input: unknown, commit: boolean): Promise<ImportResult> {
  const parsed = request.safeParse(input)
  if (!parsed.success || Buffer.byteLength(JSON.stringify(parsed.data)) > maxBytes)
    return {
      error:
        "Use a smaller file with a header and 1 to 250 data rows. Check for invalid or very long cells.",
    }
  const { orgId, kind } = parsed.data
  try {
    const ctx = await access(kind, orgId)
    return await db.transaction(async (tx) => {
      // Serialize simultaneous imports for the same business and recheck after waiting.
      if (commit)
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${orgId}),hashtext(${kind}))`)
      const attempt =
        commit && parsed.data.requestId
          ? await creationAttempt(tx, ctx, parsed.data.requestId, ["sheet", kind, parsed.data.rows])
          : undefined
      if (attempt?.prior) {
        const result = z
          .object({ created: z.number(), codes: z.array(z.string()) })
          .parse(attempt.prior)
        return {
          created: result.created,
          assigned: parsed.data.rows.slice(1).map((row, i) => ({
            line: row.line,
            name: row.values[parsed.data.rows[0]!.values.findIndex((h) => key(h) === "name")]!,
            detail: result.codes[i]!,
          })),
        }
      }
      const type =
        kind === "customers" ? "customer" : kind === "products" ? "product" : "catalog_item"
      const fields = (await fieldSet(orgId, type, tx)).fields.filter((f) => !f.archived)
      const prepared = prepare(parsed.data, ctx.user.id, fields)
      if (!prepared.batch) return { error: prepared.error }
      const { entries, seen, people, products, items, extras } = prepared.batch
      if (kind === "catalog") {
        const settings = tx
          .select({ currency: posSettings.currency })
          .from(posSettings)
          .where(eq(posSettings.orgId, orgId))
        const [till] = await (commit ? settings.for("share") : settings)
        const currency = till?.currency ?? (await getFeatures(orgId, tx)).business.currency
        for (const row of entries)
          if (!row.error && row.currency !== currency)
            row.error = "Use the current till currency: " + currency
      }
      const existing = await findConflicts(tx, orgId, kind, seen)
      const review = entries.map(({ keys, currency: _currency, ...row }) => {
        const conflict = keys.find((id) => existing.has(id))
        if (!row.error && conflict)
          row.error = "This " + conflict.split(":")[0] + " already exists."
        return row
      })
      if (!commit || review.some((r) => r.error)) return { rows: review }
      // No stock, ownership, approvals or financial postings can be supplied by a file.
      // Reserve every explicit scan value before the first blank SKU is issued.
      const records = kind === "customers" ? people : kind === "products" ? products : items
      if (kind !== "customers" && seen.size) {
        const claims = entries.flatMap((row, i) =>
          row.keys.map((k) => ({
            orgId,
            code: k.slice("SKU/barcode:".length),
            itemId: records[i]!.id!,
          })),
        )
        await tx.insert(itemClaim).values(claims.sort((a, b) => a.code.localeCompare(b.code)))
      }
      const added =
        kind === "customers"
          ? await tx
              .insert(customer)
              .values(people)
              .returning({ id: customer.id, name: customer.name, code: customer.businessRef })
          : kind === "products"
            ? await tx
                .insert(product)
                .values(products)
                .returning({ id: product.id, name: product.name, code: product.sku })
            : await tx
                .insert(catalogItem)
                .values(items)
                .returning({ id: catalogItem.id, name: catalogItem.name, code: catalogItem.sku })
      if (extras.length) await tx.insert(fieldTables[type]).values(extras)
      if (kind === "customers")
        await tx.insert(crmActivity).values(
          added.map((r) => ({
            orgId,
            customerId: r.id,
            kind: "system" as const,
            body: ctx.user.name + " imported " + r.name,
            createdBy: ctx.user.id,
          })),
        )
      await tx.insert(auditLog).values(
        added.map((r) => ({
          orgId,
          actorId: ctx.user.id,
          actorName: ctx.user.name,
          actorEmail: ctx.user.email,
          action: type + ".created",
          targetType: type,
          targetId: r.id,
          summary: "Imported " + r.name,
          metadata: { source: "spreadsheet", batchSize: added.length },
        })),
      )
      const codesById = new Map(added.map((row) => [row.id, row.code!]))
      const codes = records.map((row) => codesById.get(row.id!)!)
      await attempt?.remember({ created: added.length, codes })
      if (attempt || products.some((p) => !p.sku) || items.some((p) => !p.sku))
        return {
          created: added.length,
          assigned: review.map((row, i) => ({ ...row, detail: codes[i]! })),
        }
      return { created: added.length }
    })
  } catch (e) {
    if (e instanceof CreationConflict) return { error: e.message }
    if (e instanceof AuthError)
      return { error: "Access or business changed. Reload this page before importing." }
    if ((e as { cause?: { code?: string } })?.cause?.code === "23505")
      return { error: "A record already exists. No rows were imported. Review the file again." }
    throw e
  }
}
