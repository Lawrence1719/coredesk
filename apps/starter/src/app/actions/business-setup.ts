"use server"
import { requireOrg } from "@templates/auth/guards"
import { CURRENCIES } from "@templates/core"
import { FeaturesError, saveSetupReview } from "@templates/features"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { businessSetup } from "@/lib/business-setup"
import { saveLocationAction, saveProductAction } from "./inventory"
import { createCatalogItemAction, saveRegisterAction } from "./pos"

const request = z.strictObject({
  orgId: z.string(),
  version: z.string(),
  schemaVersion: z.int().nonnegative().optional(),
  step: z.string(),
  requestId: z.uuid().optional(),
  values: z.record(z.string(), z.string()),
  reopen: z.boolean().optional(),
})
type Result = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> }

export async function saveSetupAction(input: unknown): Promise<Result> {
  const ctx = await requireOrg()
  const parsed = request.safeParse(input)
  if (!parsed.success || parsed.data.orgId !== ctx.orgId)
    return { ok: false, error: "Check the active business and reload setup." }
  const { values, step, version, reopen = false } = parsed.data
  try {
    const plan = await businessSetup(ctx)
    const selected = plan.steps.find((s) => s.id === step)
    if (!selected || plan.version !== version)
      return { ok: false, error: "Setup changed. Reload before continuing." }
    if (selected.record || (reopen && !selected.complete))
      return { ok: false, error: "This step changed. Reload to see the latest details." }
    if ((step === "product" || step === "item") && values.currency !== plan.currency)
      return {
        ok: false,
        error: "The currency changed. Reload setup and check the price before saving.",
      }
    const custom = {
      recordVersion: 0,
      schemaVersion: parsed.data.schemaVersion ?? 0,
      values: Object.fromEntries(
        Object.entries(values)
          .filter(([k]) => k.startsWith("custom."))
          .map(([k, v]) => [k.slice(7), v]),
      ),
    }
    const name = values.name ?? ""
    const item = { name, sku: values.sku ?? "", unit: values.unit ?? "", price: values.price ?? "" }
    let result: Result
    switch (selected.id) {
      case "location":
        result = await saveLocationAction(null, {
          name,
          address: values.address,
          addressBook: values.addressBook,
        })
        break
      case "product": {
        const currency = z.enum(CURRENCIES).safeParse(plan.currency)
        if (!currency.success)
          return {
            ok: false,
            error: "Choose a supported currency in Business defaults or POS setup.",
          }
        result = await saveProductAction(
          null,
          {
            ...item,
            cost: values.cost,
            currency: currency.data,
          },
          ctx.orgId,
          custom,
          parsed.data.requestId,
        )
        break
      }
      case "register": {
        if (plan.inventory && !plan.locations.some((l) => l.id === values.locationId))
          return { ok: false, error: "Choose an active stock location." }
        result = await saveRegisterAction(null, {
          name,
          locationId: plan.inventory ? values.locationId : null,
        })
        break
      }
      case "item":
        result = await createCatalogItemAction(
          {
            ...item,
            kind: values.kind === "good" ? "good" : "service",
          },
          plan.currency,
          ctx.orgId,
          custom,
          parsed.data.requestId,
        )
        break
      default:
        await saveSetupReview(ctx, version, selected.id, values, reopen)
        result = { ok: true }
    }
    if (result.ok) revalidatePath("/", "layout")
    return result
  } catch (e) {
    if (e instanceof FeaturesError) return { ok: false, error: e.message }
    throw e
  }
}
