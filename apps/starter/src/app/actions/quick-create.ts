"use server"

import { AuthError } from "@templates/auth/guards"
import { CrmError } from "@templates/crm"
import { InventoryError } from "@templates/inventory"
import {
  customerEditForm,
  customerForm,
  expenseForm,
  invoiceForm,
  productEditForm,
  productForm,
} from "@/lib/creation-forms"
import { deskAccess } from "@/lib/desk-access"
import { requireModulePermission } from "@/lib/module-access"
import { quickChoices } from "@/lib/quick-create"

/** The caller only supplies a stale-tab check and a requested kind, never a grant. */
export async function loadQuickForm(expectedOrgId: string, kind: unknown) {
  const desk = await deskAccess()
  if (expectedOrgId !== desk.orgId) return { kind: "denied" } as const
  const choices = await quickChoices()
  switch (choices.find((item) => item === kind)) {
    case "customer":
      return { kind: "customer", props: await customerForm(desk) } as const
    case "product":
      return { kind: "product", props: await productForm(desk) } as const
    case "invoice":
      return {
        kind: "invoice",
        props: await invoiceForm(desk, "invoice"),
        canAddCustomer: choices.includes("customer"),
      } as const
    case "expense":
      return {
        kind: "expense",
        props: await expenseForm(desk),
        approvals: desk.features.approvals.enabled,
      } as const
    case "task":
      return { kind: "task", props: { assigneeId: desk.user.id } } as const
    default:
      return { kind: "denied" } as const
  }
}

/** A preview is not a grant to load private fields. Re-check access before fetching them. */
export async function loadRecordEditor(expectedOrgId: string, kind: unknown, id: unknown) {
  const denied = { kind: "denied" } as const
  if (!expectedOrgId || typeof id !== "string") return denied
  try {
    switch (kind) {
      case "customer": {
        const ctx = await requireModulePermission(
          "crm",
          { customer: ["read", "write"] },
          expectedOrgId,
        )
        return { kind, props: await customerEditForm(ctx, id) } as const
      }
      case "product": {
        const ctx = await requireModulePermission(
          "inventory",
          { inventory: ["read", "manage"] },
          expectedOrgId,
        )
        return { kind, props: await productEditForm(ctx, id) } as const
      }
      default:
        return denied
    }
  } catch (error) {
    if (
      error instanceof AuthError ||
      ((error instanceof CrmError || error instanceof InventoryError) &&
        (error.status === 404 || error.status === 403))
    )
      return denied
    throw error
  }
}
